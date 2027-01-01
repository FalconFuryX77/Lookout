// The app's window, driven in a headless browser, on made-up data with the scanner in test mode.
// Every request the page makes outside the scanner is refused and listed at the end.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { recorder, startServer, openBrowser, api, sleep, testPort, removeDir, APP } from './lib.mjs';
import { makeData, HOSTILE } from './fixture.mjs';
import { effectiveTime } from '../public/filters.mjs';

// a hard time limit per check: if no check finishes for 5 minutes the file fails, saying after which check, and stops
const { check, note, done, onStall } = recorder('Window (headless browser, made-up data)', { stallMs: 5 * 60000 });
const { dir, ids } = await makeData();
// three roles a community list gave only a title for (R-4.1-02, build step 16): one whose posting text was read later,
// one waiting to be read from its SmartRecruiters posting, one whose link Lookout cannot read; ten days old, so the
// other checks' lists and counts at the top are not moved
{
  const { Store } = await import('../src/store.mjs'); const st = new Store(dir); await st.load(); const t = new Date(Date.now() - 10 * 864e5).toISOString();
  const row = (title, url, description) => st.ingest({ source: 'gh:example/list', title, company: 'Marlowe Data', url, location: 'Bengaluru, India', description, postedAt: t, precision: 'date' }).job;
  const done = row('Platform Engineer, Text Read', 'https://jobs.smartrecruiters.com/marlowedata/744000111111111', 'Category: Software');
  st.rereadText(done, { text: `About the role\nYou will build the data platform at Marlowe Data with the rest of the team, from the first design to production.\nRequirements\n• Python and SQL every day\n• Comfortable with Docker and Git\n• Clear writing and a habit of asking questions\nWe review every application within two weeks and reply to everyone who applies.\nYou will pair with an engineer in your first weeks and own a small part of the product by the end of your first month.` });
  done.textFetch = { at: t, r: 'read', n: 1, via: 'smartrecruiters' }; ids.textRead = done.id;
  ids.textWait = row('Platform Engineer, Text Waiting', 'https://jobs.smartrecruiters.com/marlowedata/744000222222222', 'Category: Software').id;
  ids.textNone = row('Platform Engineer, Text Elsewhere', 'https://careers.marlowedata.example/jobs/77', 'Category: Software').id;
  ids.amazon = st.ingest({ source: 'gh:example/list', title: 'Systems Engineer', company: 'Amazon', url: 'https://www.amazon.jobs/en/jobs/10600077/x', location: 'Bengaluru, India', description: 'Category: Software', postedAt: t, precision: 'date' }).job.id; // for the contacts of a company whose own sites are closed
  st.touch(); await st.save(); st.db?.close();
}
// one followed company (Sources, Watch a company), for For you's last section "From companies you follow" (R-4.6-17, D16)
{ const { Store } = await import('../src/store.mjs'); const st = new Store(dir); await st.load();
  st.state.watch = [{ id: 'wk', name: 'Kestrel Systems', provider: 'greenhouse', board: 'kestrelsystems', addedAt: new Date().toISOString() }]; st.touch(); await st.save(); st.db?.close(); }
// stand-ins the scanner uses in test mode only: an agent program for "Let Lookout start your agent", and Gemini with Google Search
process.env.LOOKOUT_AGENT_PROGRAM = path.join(APP, 'tests', 'fake-agent.mjs'); process.env.LOOKOUT_TEST_SEARCH = path.join(APP, 'tests', 'fake-gemini.mjs');
const server = await startServer(dir, testPort());
const B = server.url;
let br;
onStall(async () => { if (br?.errors?.length) console.log(`  last browser errors: ${br.errors.slice(-5).join(' || ')}`); await br?.close(); await server.stop(); await removeDir(dir); });
try {
  // ---------------------------------------------------------------- the scanner on its own
  await api(B, '/api/settings', { profile: { name: 'Test Person', skills: ['Python', 'SQL', 'Docker', 'TypeScript', 'React', 'Git'], yearsExp: 0 } });
  const st = (await api(B, '/api/storage')).data; check('storage is the database', st.kind === 'sqlite', `${st.roles} roles`);
  const meta = (await api(B, '/api/meta')).data; const VER = JSON.parse(fs.readFileSync(APP + '/package.json', 'utf8')).version;
  check('the window is told the version', meta.updates?.version === VER, meta.updates?.version);
  check('no alerts can go out from the test data', !meta.settings.ntfyTopic && meta.settings.desktopNotify === false && meta.filterSets.every(f => !f.alert));
  check('roles kept are computer science', meta.settings.scope === 'computing');
  const jobs = (await api(B, '/api/jobs')).data.jobs;
  check('no other fields in the list', jobs.every(j => j.cs !== false || meta.tracking[j.id]), `${jobs.length} roles`);
  const ni = (await api(B, '/api/niches')).data; check('niches are found', ni.biggest.length >= 5, ni.biggest.slice(0, 6).map(x => `${x.phrase} ${x.companies}`).join(', '));
  const bk = await fetch(B + '/api/backup'); const buf = Buffer.from(await bk.arrayBuffer());
  check('backup downloads as one database file', bk.ok && buf.slice(0, 15).toString() === 'SQLite format 3', `${(buf.length / 1024).toFixed(0)} KB`);
  const refused = await fetch(B + '/api/track', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: JSON.stringify({ id: ids.rich, status: 'saved' }) });
  check('a change sent by another website is refused', refused.status === 403);
  check('experimental sources are off by default', meta.settings.experimental?.ycSite === false && meta.settings.experimental?.wellfound === false, JSON.stringify(meta.settings.experimental));
  // LinkedIn is an experimental source (2026-12-12): a new copy starts with it off and no searches; a copy that already
  // had searches keeps reading them (switched on as if by the person, with one log line); one that had none stays off
  const liRow = meta.sources.find(s => s.id === 'linkedin');
  check('LinkedIn is off in this test data (it had no searches); its row in Sources is marked experimental and off', meta.settings.experimental?.linkedin === false && liRow?.off === true && liRow?.experimental === true, JSON.stringify(liRow));
  const liOn = await api(B, '/api/sources/toggle', { id: 'linkedin', on: true });
  check('...and its row cannot be switched on while the experimental switch is off, with the reason', liOn.status === 400 && /experimental source that is switched off/.test(liOn.data.error || ''), JSON.stringify(liOn.data));
  { const { Store } = await import('../src/store.mjs'); const made = [];
    const start = async (name, searches) => {
      const d = path.join(os.tmpdir(), `lookout-li-${name}-${process.pid}-${Date.now()}`); fs.mkdirSync(d, { recursive: true });
      if (searches) { const st = new Store(d); await st.load(); st.state.settings.linkedinSearches = searches; st.touch(); await st.save(); st.db?.close(); }
      const sv = await startServer(d, testPort()); made.push([sv, d]);
      return { m: (await api(sv.url, '/api/meta')).data, log: sv.log() };
    };
    try {
      const fresh = await start('new');
      check('a new copy: LinkedIn off, no searches, nothing said about it in the log', fresh.m.settings.experimental?.linkedin === false && Array.isArray(fresh.m.settings.linkedinSearches) && !fresh.m.settings.linkedinSearches.length && fresh.m.sources.find(s => s.id === 'linkedin')?.off === true && !/LinkedIn/.test(fresh.log), JSON.stringify(fresh.m.settings.linkedinSearches));
      const had = await start('had', [{ keywords: 'software engineer intern', location: 'India' }]);
      const lines = had.log.split('\n').filter(l => /LinkedIn/.test(l));
      check('a copy that had LinkedIn searches keeps reading them: switched on, searches kept, one log line saying why', had.m.settings.experimental?.linkedin === true && had.m.settings.linkedinSearches.length === 1 && had.m.sources.find(s => s.id === 'linkedin')?.off === false && lines.length === 1 && /stays on/.test(lines[0]), lines.join(' | '));
      const none = await start('none', []);
      check('a copy whose LinkedIn searches were empty stays off', none.m.settings.experimental?.linkedin === false && none.m.sources.find(s => s.id === 'linkedin')?.off === true);
    } finally { for (const [sv, d] of made) { await sv.stop(); await removeDir(d); } } }
  const wfOff = await api(B, '/api/watch', { url: 'https://wellfound.com/company/quillfeather-labs/jobs', name: 'Quillfeather Labs' });
  check('adding a Wellfound page while it is off is refused, with the reason', wfOff.status === 400 && /experimental source that is switched off/.test(wfOff.data.error || ''), wfOff.data.error);
  const ycOff = await api(B, '/api/watch', { provider: 'yc', board: 'quillfeather' });
  check('...and the same for a YC company page', ycOff.status === 400 && /experimental source that is switched off/.test(ycOff.data.error || ''), ycOff.data.error);
  // the browser extension's side of the scanner: the match the app shows, what Lookout knows of the company, and the prompt
  const extKey = (await api(B, '/api/access')).data.extKey; const one = jobs.find(j => j.company === 'Quillfeather Labs') || jobs[0];
  const ext = async (p, body) => { const r = await fetch(B + p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + extKey }, body: JSON.stringify(body) }); return { status: r.status, data: await r.json().catch(() => ({})) }; };
  const pg = { url: 'https://jobs.example/quillfeather/backend-99', title: 'Backend Engineer', company: one.company, location: 'Remote', description: 'We need Python, SQL and Docker. You will build services in Go with PostgreSQL and Kubernetes.' };
  const cmp = await ext('/api/ext/compare', { page: pg });
  check('extension: a job page gets the same outcome and skills sentence as the app (no number), and what Lookout knows of the company', cmp.status === 200 && !('pct' in (cmp.data.fit || {})) && /^(?:You have \d+ of the \d+ skills it names|Names few skills|Skills not known)/.test(cmp.data.fit?.line || '') && ['fit', 'close', 'aside'].includes(cmp.data.outcome?.o) && cmp.data.fit.have.includes('Python') && cmp.data.company && cmp.data.company.openRoles >= 1 && (!cmp.data.company.funding || typeof cmp.data.company.funding.label === 'string'), JSON.stringify([cmp.data.fit?.line, cmp.data.outcome?.o, cmp.data.company]));
  { const in2 = await ext('/api/ext/compare', { page: { ...pg, url: pg.url + '-2', location: 'Pune, India; Austin, TX' } }), any = await ext('/api/ext/compare', { page: { ...pg, url: pg.url + '-3', title: 'Backend Engineer 3', location: 'Remote' } });
    check('extension: a job page comes back with the countries the job is in, for the form\'s questions; none when it names none', in2.data.countries?.join() === 'India,United States' && Array.isArray(any.data.countries) && !any.data.countries.length, JSON.stringify([in2.data.countries, any.data.countries])); }
  const pr = await ext('/api/ext/prompt', { page: pg });
  check('extension: "Copy AI prompt" gets the prompt for the page, with the role and the profile and no email address', pr.status === 200 && /Backend Engineer/.test(pr.data.prompt || '') && /Test Person/.test(pr.data.prompt) && /Use only the facts below/.test(pr.data.prompt) && !/@/.test(pr.data.prompt), String(pr.data.prompt || pr.data.error).slice(0, 160));
  const noKey = await fetch(B + '/api/ext/prompt', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer wrong-key' }, body: JSON.stringify({ page: pg }) });
  check('extension: without the pairing key the scanner gives nothing', noKey.status === 401);
  // loudness stored before ntfy's five-step scale (tests/fixture.mjs) is moved over when Lookout starts
  const m0 = (await api(B, '/api/meta')).data;
  check('loudness stored as Silent, Short buzz and Long buzz is moved to Low, Default and High, in the settings and a saved view', JSON.stringify(m0.settings.loudness) === JSON.stringify({ fit: 'default' /* the stored 'apply' is 'fit' now (R-4.8-08) */, funded: 'high', intern: 'low', other: 'default', digest: 'default' }) && m0.filterSets[0].loud === 'high', JSON.stringify([m0.settings.loudness, m0.filterSets[0].loud]));
  await api(B, '/api/settings', { loudness: { funded: 'default', intern: 'default' } });
  // each profile keeps its own alert settings (made-up topics on a server that does not exist; nothing is sent)
  await api(B, '/api/settings', { ntfyServer: 'https://ntfy.invalid', ntfyTopic: 'first-profile-topic', quietHours: '22:00-07:00' });
  const made = await api(B, '/api/profiles', { action: 'create', label: 'Second Person' });
  const second = made.data.profiles?.find(x => x.active)?.id;
  const m2 = (await api(B, '/api/meta')).data.settings;
  check('a new profile starts with no phone alerts of its own', made.status === 200 && m2.ntfyTopic === '' && m2.quietHours === '' && m2.hasToken === false, JSON.stringify([m2.ntfyTopic, m2.quietHours, m2.hasToken]));
  check('a new profile starts with every kind of alert at Default', Object.values(m2.loudness || {}).length === 5 && Object.values(m2.loudness).every(v => v === 'default'), JSON.stringify(m2.loudness));
  await api(B, '/api/settings', { ntfyTopic: 'second-profile-topic', loudness: { other: 'min' } });
  await api(B, '/api/profiles', { action: 'switch', id: 'p1' });
  const m1 = (await api(B, '/api/meta')).data.settings;
  await api(B, '/api/settings', { loudness: { funded: 'max', digest: 'loudest' } }); // 'loudest' is not a step: it stays as it was
  const m1l = (await api(B, '/api/meta')).data.settings.loudness;
  await api(B, '/api/profiles', { action: 'switch', id: second });
  const m2b = (await api(B, '/api/meta')).data.settings;
  await api(B, '/api/profiles', { action: 'switch', id: 'p1' });
  const m1b = (await api(B, '/api/meta')).data.settings.loudness;
  await api(B, '/api/profiles', { action: 'switch', id: second });
  check('how loud is each profile’s own, and survives a profile switch', m1.loudness?.other === 'default' && m1l.funded === 'max' && m1l.digest === 'default' && m2b.loudness?.other === 'min' && m2b.loudness.funded === 'default' && m1b.funded === 'max' && m1b.other === 'default', JSON.stringify([m1.loudness, m1l, m2b.loudness, m1b]));
  check('switching profiles brings back each one’s own topic, server and quiet hours', m1.ntfyTopic === 'first-profile-topic' && m1.ntfyServer === 'https://ntfy.invalid' && m1.quietHours === '22:00-07:00' && m2b.ntfyTopic === 'second-profile-topic' && m2b.quietHours === '', JSON.stringify([m1.ntfyTopic, m1.quietHours, m2b.ntfyTopic, m2b.quietHours]));
  await api(B, '/api/profiles', { action: 'delete', id: second });
  await api(B, '/api/settings', { ntfyServer: 'https://ntfy.sh', ntfyTopic: '', quietHours: '', loudness: { funded: 'default' } });
  const back = (await api(B, '/api/meta')).data;
  check('...and deleting the second profile leaves the first, with alerts off again for the rest of the tests', back.profiles.length === 1 && back.profiles[0].id === 'p1' && back.settings.ntfyTopic === '' && back.settings.profile.name === 'Test Person');
  // a saved view's own loudness: kept, kept again when the view is saved without it, an old name moved over, and only a step of the scale
  const lv = await api(B, '/api/filter-sets', { name: 'Loudness check', alert: false, loud: 'max', filters: {} });
  const lv2 = await api(B, '/api/filter-sets', { id: lv.data.id, name: 'Loudness check', alert: false, filters: {} });
  const lvOld = await api(B, '/api/filter-sets', { id: lv.data.id, name: 'Loudness check', alert: false, loud: 'silent', filters: {} });
  const lv3 = await api(B, '/api/filter-sets', { id: lv.data.id, name: 'Loudness check', alert: false, loud: 'loudest', filters: {} });
  await fetch(B + '/api/filter-sets/' + encodeURIComponent(lv.data.id), { method: 'DELETE' });
  check('a saved view keeps its own loudness (Max is a choice), an old name becomes its step, and anything else means As in Settings', lv.data.loud === 'max' && lv2.data.loud === 'max' && lvOld.data.loud === 'low' && lv3.data.loud === '', JSON.stringify([lv.data.loud, lv2.data.loud, lvOld.data.loud, lv3.data.loud]));
  // AI: a made-up key (nothing can reach Google in test mode). It must never come back out of any route.
  const KEY = 'AIzaMadeUpTestKey_0123456789abcdef';
  // (changed for R-4.8-01: "Only tell me about roles that fit my profile" is gone too, since Lookout's own alerts and the bells both send; the daily number starts at 3)
  check('"Only tell me about roles that fit my profile", "Who decides", "What to show me", "Alert me for", the match floor and the Apply for me minimum are gone; alerts with sound a day start at 3', !('smartAlerts' in back.settings) && back.settings.alertDaily === 3 && ['chooser', 'show', 'alertFor', 'matchFloor', 'applyMinScore', 'alertFloor'].every(k => !(k in back.settings)), JSON.stringify(Object.keys(back.settings)));
  await api(B, '/api/settings', { geminiKey: KEY, aiModel: 'gemini-3.5-flash-lite', aiBudget: 25 });
  await api(B, '/api/settings', { geminiKey: '••••' }); // what the window sends back when the key was not touched
  const aiRoutes = ['/api/meta', '/api/ai', '/api/fit', '/api/fit/counts', '/api/fit/foryou', `/api/fit/job/${encodeURIComponent(ids.rich)}`];
  const outs = await Promise.all(aiRoutes.map(r => api(B, r)));
  check('the Gemini key, once set, is never returned by /api/meta or any AI route', outs.every(o => o.status === 200 && !JSON.stringify(o.data).includes(KEY) && !JSON.stringify(o.data).includes('geminiKey')) && outs[0].data.settings.hasGeminiKey === true && outs[1].data.hasKey === true && outs[1].data.budget === 25, aiRoutes.map((r, i) => `${r} ${outs[i].status}`).join(', '));
  const tk = await api(B, '/api/ai/test', {});
  check('test mode refuses a real call to Google, with a clear message', tk.status === 400 && /Test mode/.test(tk.data.error || '') && /no calls to Google/.test(tk.data.error) && !JSON.stringify(tk.data).includes(KEY), tk.data.error);
  const jd = await api(B, `/api/fit/job/${encodeURIComponent(ids.rich)}/judge`, {});
  check('...and no AI is asked about one role: there is no judging route, and the AI status says nothing about judging', jd.status === 404 && !('mode' in outs[1].data.status) && !('waiting' in outs[1].data.status) && !('queued' in outs[1].data.status), JSON.stringify([jd.data, outs[1].data.status]));
  const fitNow = outs[2].data.fit;
  check('the open profile has a fit profile, built by rules here, every field marked (the limits as defaults)', fitNow?.builtWith === 'rules' && fitNow.level === 'fresher' && fitNow.yearsAbove === 0 && fitNow.hideTitles.length === 0 && Object.entries(fitNow.source || {}).every(([k, x]) => x === (['yearsAbove', 'hideTitles', 'alwaysRemote', 'showAbroad', 'internsAnyway', 'hideUnpaid', 'onlyMine', 'followRoles'].includes(k) ? 'default' : 'rules')), JSON.stringify([fitNow?.builtWith, fitNow?.level, fitNow?.source]));
  const ed = await api(B, '/api/fit', { set: { yearsAbove: 3, workModes: ['Remote', 'Hybrid', 'On-site'] } });
  check('a fit profile field can be edited, and is then marked yours', ed.status === 200 && ed.data.fit.yearsAbove === 3 && ed.data.fit.source.yearsAbove === 'you' && (await api(B, '/api/fit', { set: { level: 'wizard' } })).status === 400);
  await api(B, '/api/fit', { reset: ['yearsAbove', 'workModes'] });
  const per = 4; const fy1 = (await api(B, `/api/fit/foryou?per=${per}&page=1`)).data;
  const pagesGot = [fy1]; for (let pg = 2; pg <= fy1.pages; pg++) pagesGot.push((await api(B, `/api/fit/foryou?per=${per}&page=${pg}`)).data);
  const idsAll = pagesGot.flatMap(x => x.jobs.map(j => j.id)); const past = (await api(B, `/api/fit/foryou?per=${per}&page=${fy1.pages + 1}`)).data;
  // roles already applied to go to the bottom (R-4.6-10), so the sections' order is checked on the others
  const trk = (await api(B, '/api/meta')).data.tracking || {}; const done = id => !!trk[id]?.status && trk[id].status !== 'saved';
  const secs = pagesGot.flatMap(x => x.jobs.filter(j => !done(j.id)).map(j => j.out?.sec)); const doneAtEnd = idsAll.findIndex(done) < 0 || idsAll.slice(idsAll.findIndex(done)).every(done);
  check('For you pages through every fit and close call, in its sections\' order, each once, with no fixed cap', fy1.total >= 2 && fy1.pages === Math.ceil(fy1.total / per) && idsAll.length === fy1.total && new Set(idsAll).size === fy1.total && past.jobs.length === 0 && pagesGot.every(x => x.jobs.every(j => ['fit', 'close'].includes(j.out?.o) && j.out.skills?.line && (j.out.o === 'fit' || j.out.open?.length))) && secs.every((s, i) => !i || secs[i - 1] <= s) && doneAtEnd, `${fy1.total} roles in ${fy1.pages} pages: ${JSON.stringify(secs)}`);
  check('...and says how many fit, how many are close calls and how many are on file, by outcome, never by a verdict', fy1.by && typeof fy1.by.fit === 'number' && typeof fy1.by.close === 'number' && typeof fy1.by.aside === 'number' && fy1.onFile >= fy1.total && fy1.sections.reduce((a, b) => a + b, 0) === fy1.total && !/verdict|"score"|Not judged/.test(JSON.stringify(fy1)), JSON.stringify(fy1.by));
  await api(B, '/api/clear', { what: 'ai' });
  const afterClear = (await api(B, '/api/meta')).data.settings; await api(B, '/api/unclear', { what: 'ai' }); const afterUndo = (await api(B, '/api/meta')).data.settings;
  check('Clear removes the key in one click, and Undo puts it back', afterClear.hasGeminiKey === false && afterUndo.hasGeminiKey === true && afterUndo.aiBudget === 25);
  await api(B, '/api/clear', { what: 'ai' }); // no key for the rest of the tests

  // ---------------------------------------------------------------- the window
  br = await openBrowser(B);
  const { js, waitFor, key, goto } = br;
  const pageWarnings = []; br.on(m => { if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'warning') pageWarnings.push(m.params.args.map(a => a.value ?? a.description ?? '').join(' ')); });
  await br.send('Page.addScriptToEvaluateOnNewDocument', { source: "window.EventSource = class extends EventSource { constructor(...a) { super(...a); window.__feed = this; } }; try { if (!sessionStorage.getItem('showTour')) localStorage.setItem('lk2.tour', 'true'); } catch {} try { window.__csp = JSON.parse(sessionStorage.getItem('csp') || '[]'); } catch { window.__csp = []; } document.addEventListener('securitypolicyviolation', e => { window.__csp.push(e.violatedDirective + ' ' + (e.blockedURI || 'inline')); try { sessionStorage.setItem('csp', JSON.stringify(window.__csp)); } catch {} });" });
  await goto(B + '/#jobs'); check('the list loads', await waitFor(`document.querySelector('#list .row')`)); await sleep(1200);
  await js(`localStorage.setItem('lk2.welcomed.p1', 'true'); document.querySelector('#chips #clearAll')?.click(); return 1;`); await sleep(800);

  const navWas = await js(`return ['#nSignals', '#nSources'].map(x => { const e = document.querySelector(x), t = e.textContent; e.textContent = 'old'; return t; });`);
  // the first scan of a new copy: many roles arrive at once and quietly (from boards read for the first time) while the list is empty
  { const r = await js(`const d = (await (await fetch('/api/jobs')).json()).jobs, like = d.find(j => j.id === document.querySelector('#list .row').dataset.id);
      const roles = (n, what) => Array.from({ length: n }, (_, i) => ({ ...like, id: 'made-' + what + i, title: 'Zzquokka Engineer ' + i, company: 'Quokka ' + what + i }));
      const say = x => window.__feed.dispatchEvent(new MessageEvent('jobs', { data: JSON.stringify(x) })), rows = () => document.querySelectorAll('#list .row').length, pill = () => !document.querySelector('#newPill').classList.contains('hidden');
      const q = document.querySelector('#q'), type = async t => { q.value = t; q.dispatchEvent(new Event('input', { bubbles: true })); await w(900); };
      await type('zzquokka'); const empty = /Nothing matches/.test(document.querySelector('#list').textContent);
      say({ added: roles(30, 'a'), quiet: true }); await w(5600); const shown = rows(), count = document.querySelector('#viewCount').textContent;
      say({ added: roles(5, 'b'), quiet: true }); await w(5600); const after = rows(), pillAfter = pill();
      say({ added: [], removed: [...roles(30, 'a'), ...roles(5, 'b')].map(j => j.id) }); await type(''); return { empty, shown, count, after, pillAfter, left: document.querySelectorAll('#list .row[data-id^="made-"]').length };`);
    check('an empty list shows the roles of a first scan as they arrive, also when they are many', r.empty && r.shown === 30 && /^30 roles/.test(r.count), JSON.stringify(r));
    check('...and a list that is already filled is not moved by roles that are no news', r.after === 30 && !r.pillAfter && r.left === 0, JSON.stringify(r)); }
  check('the counts of Signals and Sources in the sidebar follow the scan by themselves', await js(`const now = () => ['#nSignals', '#nSources'].map(x => document.querySelector(x).textContent);
      for (let i = 0; i < 70 && now().includes('old'); i++) await w(500); return JSON.stringify(now()) === ${JSON.stringify(JSON.stringify(navWas))} && now()[0] !== '0';`), navWas.join(', '));
  check('list is grouped by freshness', await js(`return document.querySelectorAll('#list .grp').length >= 1 && !!document.querySelector('#list .row');`));
  // nothing sits over anything: row buttons have their own place, and messages their own strip
  check('Save and Hide sit at the end of each row, always shown, and cover neither the time nor the score', await js(`const row = document.querySelector('#list .row'); const a = row.querySelector('.r-acts'), t = row.querySelector('.r-right'); const ra = a.getBoundingClientRect(), rt = t.getBoundingClientRect(); return getComputedStyle(a).position === 'static' && getComputedStyle(a).display !== 'none' && ra.width > 20 && ra.left >= rt.right - 1 && ra.right <= row.getBoundingClientRect().right + 1 && getComputedStyle(row.querySelector('.t-time')).visibility === 'visible';`));
  check('a message takes a strip of its own under the screen instead of sitting over it', await js(`document.querySelector('#list .row [data-act="save"]').click(); await w(700); const s = document.querySelector('#toasts'), v = document.querySelector('#v-jobs'); const ok = getComputedStyle(s).position === 'static' && s.getBoundingClientRect().top >= v.getBoundingClientRect().bottom - 1 && /Saved/.test(s.textContent); [...s.querySelectorAll('button')].find(b => b.textContent === 'Undo')?.click(); await w(700); return ok;`));
  check('briefing shows when no role is open', await waitFor(`document.querySelector('#detail .brief .radar') && document.querySelectorAll('.brief-stats button').length === 3`, 8000));
  check('the briefing lists skills these roles ask for that you don’t list, with the count behind each', await js(`const g = document.querySelector('#detail #grow'); return !!g && g.querySelectorAll('.grow-list li').length >= 1 && /Asked for by \\d+ of them/.test(g.textContent) && /counts, not advice/.test(g.textContent);`), await js(`return (document.querySelector('#detail #grow')?.textContent || 'no section').replace(/\\s+/g, ' ').slice(0, 170);`));
  check('...and, after a scan, listed skills the scanned work does not show (and not the one it does)', await js(`const g = document.querySelector('#detail #grow'); const lists = g ? [...g.querySelectorAll('.grow-list')] : []; const t = lists[1]?.textContent || ''; return lists.length === 2 && /Listed, but not shown in your scanned work/.test(g.textContent) && /do not show it/.test(t) && !/Python/.test(t);`), await js(`return ([...document.querySelectorAll('#detail #grow .grow-list')][1]?.textContent || 'no second list').replace(/\\s+/g, ' ').slice(0, 160);`));
  check('the wording gives no advice', await js(`return !/should|recommend|worth|brush up|improve your chances/i.test(document.querySelector('#detail #grow')?.textContent || 'x should');`));
  await js(`document.querySelector('#growPrompt').click(); return 1;`); await sleep(400);
  check('the skills section opens the same counts as a prompt, with no contact details in it', await js(`const d = document.querySelector('#promptDlg'), t = document.querySelector('#promptText').value; const first = document.querySelector('#grow .grow-list li b').textContent; return d.open && /skills/.test(document.querySelector('#promptTitle').textContent) && t.includes('- ' + first + ': named by') && /not how much it matters/.test(t) && !/@|https?:/.test(t) && /its own view, not Lookout/.test(d.textContent) && !/read the email/.test(d.textContent);`), await js(`return document.querySelector('#promptText').value.replace(/\\s+/g, ' ').slice(0, 160);`));
  await js(`document.querySelector('#promptClose').click(); return 1;`); await sleep(200);
  const before = await js(`return document.querySelector('#viewCount').textContent;`);
  await js(`document.querySelector('.brief-stats [data-bq="day"]').click(); return 1;`); await sleep(900);
  const after = await js(`return document.querySelector('#viewCount').textContent;`);
  check('briefing "Today" narrows the list', after !== before, `${before} → ${after}`);
  await js(`document.querySelector('#chips #clearAll')?.click(); return 1;`); await sleep(700);
  // hover actions
  const rid = await js(`return document.querySelector('#list .row').dataset.id;`);
  await js(`document.querySelector('#list .row [data-act="save"]').click(); return 1;`); await sleep(900);
  check('hover Save marks the row saved without opening it', await js(`return document.querySelector('#list .row[data-id="${rid}"] .r-flag')?.textContent === 'Saved' && !document.querySelector('#detail .d-head');`));
  await js(`document.querySelector('#list .row[data-id="${rid}"] [data-act="save"]').click(); return 1;`); await sleep(700);
  check('hover Save again clears it', await js(`return !document.querySelector('#list .row[data-id="${rid}"] .r-flag');`));
  await js(`document.querySelector('#list .row[data-id="${rid}"] [data-act="hide"]').click(); return 1;`); await sleep(1000);
  check('hover Hide removes the row and offers Undo', await js(`return !document.querySelector('#list .row[data-id="${rid}"]') && /Undo/.test(document.querySelector('#toasts').textContent);`));
  await js(`[...document.querySelectorAll('#toasts .toast button')].filter(b => b.textContent === 'Undo').at(-1)?.click(); return 1;`); await sleep(1000);
  check('Undo brings it back', await js(`return !!document.querySelector('#list .row[data-id="${rid}"]');`));
  // roles from one company are one entry: its first role, then "N more roles at X", which opens in place
  const LIST_READ = `const rows = [...document.querySelectorAll('#list .row')]; const lines = [...document.querySelectorAll('#list .co-more')];
    const cos = rows.map(r => r.querySelector('.r-co').textContent); const folded = lines.reduce((a, l) => a + (+l.dataset.n || 0), 0);
    const head = document.querySelector('#viewCount').textContent.match(/^([\\d,]+) roles? at ([\\d,]+) compan/); const num = s => +String(s).replace(/,/g, '');`;
  // the company with new roles folded, and the most of them, so "N new" and Down through several rows are both tried
  const grp = await js(`${LIST_READ} const l = lines.slice().sort((a, b) => (/ new$/.test(b.textContent) - / new$/.test(a.textContent)) || (b.dataset.n - a.dataset.n))[0], lead = l?.previousElementSibling;
    return { rows: rows.length, unique: new Set(cos).size === cos.length, folded, roles: head && num(head[1]), companies: head && num(head[2]), head: document.querySelector('#viewCount').textContent,
      lineText: l?.textContent, leadCo: lead?.querySelector('.r-co')?.textContent, afterLead: lead?.classList.contains('row'), n: +l?.dataset.n, key: l?.dataset.co };`);
  check('the list shows each company once: its first role as a row and, under it, "N more roles at <company>"', grp.rows > 3 && grp.unique && grp.folded > 0 && grp.afterLead && new RegExp(`^${grp.n} more roles? at ${grp.leadCo}(, \\d+ new)?$`).test(grp.lineText), JSON.stringify(grp));
  check('...and the header still counts every role, and says at how many companies: "N roles at M companies"', grp.roles === grp.rows + grp.folded && grp.companies === grp.rows, grp.head);
  const opened = await js(`const l = [...document.querySelectorAll('#list .co-more')].find(x => x.dataset.co === ${JSON.stringify(grp.key)}); const fresh = +((l.textContent.match(/, (\\d+) new$/) || [])[1] || 0); l.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); await w(500);
    const rows = [...document.querySelectorAll('#list .row')].filter(r => r.querySelector('.r-co').textContent === ${JSON.stringify(grp.leadCo)});
    const close = [...document.querySelectorAll('#list .co-more')].find(x => x.dataset.co === ${JSON.stringify(grp.key)});
    return { sel: !!document.querySelector('#list .row.sel'), n: rows.length, next: rows.every((r, i) => !i || r.previousElementSibling === rows[i - 1]), close: close?.textContent, closeAfter: close?.previousElementSibling === rows.at(-1), fresh, hot: rows.slice(1).filter(r => r.classList.contains('hot')).length, expanded: close?.getAttribute('aria-expanded') };`);
  check('clicking the line opens every one of them in place, as normal rows, and "Show fewer roles at <company>" follows them; no role is opened by it', !opened.sel && opened.n === grp.n + 1 && opened.next && opened.close === `Show fewer roles at ${grp.leadCo}` && opened.closeAfter && opened.expanded === 'true', JSON.stringify(opened));
  check('...the closed line said how many of the folded roles are new, the same ones the rows mark as new', opened.fresh === opened.hot, JSON.stringify(opened));
  const shut = await js(`[...document.querySelectorAll('#list .co-more')].find(x => x.dataset.co === ${JSON.stringify(grp.key)}).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); await w(500); return { n: [...document.querySelectorAll('#list .row')].filter(r => r.querySelector('.r-co').textContent === ${JSON.stringify(grp.leadCo)}).length, line: [...document.querySelectorAll('#list .co-more')].find(x => x.dataset.co === ${JSON.stringify(grp.key)})?.textContent };`);
  check('...and "Show fewer" folds them again', shut.n === 1 && shut.line === grp.lineText, JSON.stringify(shut));
  // the keyboard: Down stops at the line, Enter opens it and moves to the first role it shows
  const press = async (k, code, vk, text) => { for (const type of ['keyDown', 'keyUp']) await br.send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, text: type === 'keyDown' ? text : undefined }); await sleep(400); };
  const leadId = await js(`const l = [...document.querySelectorAll('#list .co-more')].find(x => x.dataset.co === ${JSON.stringify(grp.key)}); return l.previousElementSibling.dataset.id;`);
  await js(`document.querySelector('#list .row[data-id="${leadId}"]').click(); await w(800); document.activeElement?.blur(); return 1;`);
  await press('ArrowDown', 'ArrowDown', 40);
  const kb1 = await js(`const a = document.activeElement; return { onLine: a?.classList.contains('co-more') && a.dataset.co === ${JSON.stringify(grp.key)}, sel: document.querySelector('#list .row.sel')?.dataset.id };`);
  await press('Enter', 'Enter', 13, '\r'); await sleep(600);
  const kb2 = await js(`const rows = [...document.querySelectorAll('#list .row')].filter(r => r.querySelector('.r-co').textContent === ${JSON.stringify(grp.leadCo)}); return { n: rows.length, sel: document.querySelector('#list .row.sel')?.dataset.id, second: rows[1]?.dataset.id, third: rows[2]?.dataset.id };`);
  await press('ArrowDown', 'ArrowDown', 40); await sleep(300);
  const kb3 = await js(`return document.querySelector('#list .row.sel')?.dataset.id;`);
  await press('ArrowUp', 'ArrowUp', 38); await press('ArrowUp', 'ArrowUp', 38); await sleep(300);
  const kb4 = await js(`return document.querySelector('#list .row.sel')?.dataset.id;`);
  check('keyboard: Down from a company’s first role stops at its "more roles" line', kb1.onLine && kb1.sel === leadId, JSON.stringify(kb1));
  check('...Enter opens it and moves to the first role it shows; Down and Up go on through the rows', kb2.n === grp.n + 1 && kb2.sel === kb2.second && (grp.n < 2 || kb3 === kb2.third) && kb4 === leadId, JSON.stringify({ kb2, kb3, kb4, leadId }));
  await js(`[...document.querySelectorAll('#list .co-more')].find(x => x.dataset.co === ${JSON.stringify(grp.key)})?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); await w(400); document.querySelector('#dClose')?.click(); await w(300); return 1;`);
  // a link to a role folded under its company opens the company's roles and the role
  const foldedId = await js(`const l = [...document.querySelectorAll('#list .co-more')].at(-1); const key = l.dataset.co, co = l.previousElementSibling.querySelector('.r-co').textContent, lead = l.previousElementSibling.dataset.id;
    l.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); await w(400); const ids = [...document.querySelectorAll('#list .row')].filter(r => r.querySelector('.r-co').textContent === co).map(r => r.dataset.id);
    [...document.querySelectorAll('#list .co-more')].find(x => x.dataset.co === key).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); await w(400);
    return { co, key, ids, lead, closed: [...document.querySelectorAll('#list .row')].filter(r => r.querySelector('.r-co').textContent === co).length };`);
  const target = foldedId.ids.at(-1);
  check('(a folded role to link to)', foldedId.closed === 1 && target && target !== foldedId.lead, JSON.stringify(foldedId));
  await js(`location.hash = '#job:${target}'; return 1;`); await waitFor(`document.querySelector('#detail .d-head')`, 15000); await sleep(800);
  const dl = await js(`return { sel: document.querySelector('#list .row.sel')?.dataset.id, line: [...document.querySelectorAll('#list .co-more')].find(x => x.dataset.co === ${JSON.stringify(foldedId.key)})?.textContent, hash: location.hash };`);
  check('a link to a role folded under its company (#job:<id>) opens that company’s roles and shows the role selected', dl.sel === target && dl.line === `Show fewer roles at ${foldedId.co}`, JSON.stringify(dl));
  await js(`[...document.querySelectorAll('#list .co-more')].find(x => x.dataset.co === ${JSON.stringify(foldedId.key)})?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); await w(400); document.querySelector('#dClose')?.click(); await w(300); return 1;`);
  // a role
  await js(`[...document.querySelectorAll('.vw')].find(v => /software internships/i.test(v.textContent))?.click(); return 1;`); await sleep(900);
  await js(`const q = document.querySelector('#q'); q.value = 'quillfeather'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;`); await sleep(1200);
  await js(`(document.querySelector('#list .row[data-id="${ids.rich}"]') || document.querySelector('#list .row')).click(); return 1;`);
  await waitFor(`document.querySelector('#detail .d-head')`, 15000); await sleep(900);
  check('the right role opens', await js(`return document.querySelector('#list .row.sel')?.dataset.id;`) === ids.rich);
  check('role shows a match summary', !!await js(`return !!document.querySelector('#detail .matchcard');`), await js(`return document.querySelector('#detail .matchcard')?.innerText.replace(/\\s+/g, ' ').slice(0, 110);`));
  check('posting is set as paragraphs and lists', await js(`return document.querySelectorAll('#detail .desc p, #detail .desc li').length > 3;`), await js(`return document.querySelectorAll('#detail .desc p').length + ' paragraphs, ' + document.querySelectorAll('#detail .desc li').length + ' bullets';`));
  check('more roles at the company are listed', await js(`return !!document.querySelector('#detail [data-open]');`));
  check('contacts show (from saved data)', await waitFor(`/careers@quillfeatherlabs\\.example/.test(document.querySelector('#contacts')?.textContent || '')`, 8000), await js(`return (document.querySelector('#contacts')?.textContent || 'no #contacts').replace(/\\s+/g, ' ').slice(0, 140);`));
  // founders: where each name was read, and the caution mark
  check('founders show the page each name was read from', await js(`const p = [...document.querySelectorAll('#contacts .person')]; return p.length === 2 && p.every(x => /Read from/.test(x.textContent) && x.querySelector('a[href^="https://quillfeatherlabs.example"]'));`), await js(`return [...document.querySelectorAll('#contacts .person')].map(x => x.textContent.replace(/\\s+/g, ' ').trim()).join(' | ').slice(0, 200);`));
  check('a name read from one line of text carries a "Check this" mark, and the certain one does not', await js(`const p = [...document.querySelectorAll('#contacts .person')]; const sure = p.find(x => /Founder 1 Example/.test(x.textContent)), maybe = p.find(x => /Maybe Person1/.test(x.textContent)); return !!sure && !!maybe && !sure.querySelector('.caution') && /Check this/.test(maybe.querySelector('.caution')?.textContent || '') && /misreading/.test(maybe.querySelector('.caution').title);`));
  // the prompt for the person's own AI
  check('Email and its copy-prompt button are one joined control', await js(`const p = document.querySelector('#detail .d-actions .btn-pair'); return !!p && p.children.length === 2 && p.children[0].id === 'dDraft' && p.children[1].id === 'dPrompt' && /Copy AI prompt/.test(p.children[1].getAttribute('aria-label')) && !!p.children[1].querySelector('svg');`));
  await js(`document.querySelector('#dPrompt').click(); return 1;`); await sleep(600);
  // one click copies; "View it" shows what was copied (where the browser refuses to copy, the prompt opens by itself)
  const how = await js(`if (document.querySelector('#promptDlg').open) return 'opened'; const b = [...document.querySelectorAll('#toasts .toast')].find(t => /AI prompt copied/.test(t.textContent))?.querySelector('button'); if (!b) return 'nothing happened'; b.click(); return 'copied';`); await sleep(400);
  check('the copy button copies the prompt in one click, or shows it when copying is refused', how === 'opened' || how === 'copied', how);
  const prompt = await js(`return document.querySelector('#promptDlg').open ? document.querySelector('#promptText').value : 'dialog not open';`);
  check('the prompt can be read in full', /Software Engineering Intern/.test(prompt) && /Company: Quillfeather Labs/.test(prompt) && /Use only the facts below/.test(prompt), String(prompt).replace(/\s+/g, ' ').slice(0, 150));
  check('...addressed to the certain founder, never the uncertain name', /Name: Founder 1 Example/.test(prompt) && !/Maybe Person1/.test(prompt));
  check('...with the person’s name and skills, and no email address', /Name: Test Person/.test(prompt) && /Skills I have that the posting names: /.test(prompt) && !/@/.test(prompt.replace(/"""[\s\S]*"""/, '')));
  check('...and says plainly that Lookout sends it nowhere', await js(`return /sends it nowhere/.test(document.querySelector('#promptDlg').textContent) && /cannot check what that AI writes/.test(document.querySelector('#promptDlg').textContent);`));
  await js(`document.querySelector('#promptCopy').click(); return 1;`); await sleep(400);
  check('Copy answers either way', await js(`return /Copied|Could not copy/.test(document.querySelector('#promptMsg').textContent);`), await js(`return document.querySelector('#promptMsg').textContent;`));
  await js(`document.querySelector('#promptClose').click(); return 1;`); await sleep(300);  check('a role offers Wellfound with a note', await js(`return !!document.querySelector('#detail .wf') && !!document.querySelector('#wfCopy');`));
  await js(`document.querySelector('#stepper [data-st="applied"]').click(); return 1;`); await sleep(900);
  check('stepper: Applied lights up and Saved reads done', await js(`return document.querySelector('#stepper [data-st="applied"]').classList.contains('on') && document.querySelector('#stepper [data-st="saved"]').classList.contains('done');`));
  await js(`document.querySelector('#stepper [data-st="applied"]').click(); return 1;`); await sleep(700); // clear it again
  await js(`document.querySelector('#dApply').addEventListener('click', e => e.preventDefault(), { once: true }); document.querySelector('#dApply').click(); return 1;`); await sleep(5300);
  await js(`window.dispatchEvent(new Event('focus')); return 1;`); await sleep(500);
  check('coming back after Apply asks "Did you apply?"', await js(`return /Did you apply/.test(document.querySelector('#toasts').textContent);`));
  await js(`[...document.querySelectorAll('#toasts .toast button')].find(b => b.textContent === 'Mark applied')?.click(); return 1;`); await sleep(900);
  check('"Mark applied" records it', await js(`return document.querySelector('#stepper [data-st="applied"]').classList.contains('on');`));
  // keyboard
  await js(`document.activeElement?.blur(); return 1;`); await key('?', 'Slash');
  check('? opens the shortcuts overlay', await js(`return document.querySelector('#keysDlg').open;`));
  await js(`document.querySelector('#keysClose').click(); return 1;`); await sleep(300);
  await js(`document.activeElement?.blur(); document.body.focus(); return 1;`); await key('g'); await key('p'); await sleep(700);
  check('G then P goes to the pipeline', await js(`return location.hash;`) === '#pipeline');
  check('pipeline shows five columns with cards', await js(`return document.querySelectorAll('#kanban .col').length === 5 && document.querySelectorAll('#kanban .pcard').length >= 5;`), await js(`return document.querySelectorAll('#kanban .pcard').length + ' cards';`));
  // "Any reply?" on the role written to nine days ago
  const t0 = (await api(B, '/api/meta')).data.tracking[ids.waiting];
  check('a role written to over a week ago asks "Any reply?"; newer ones do not', await js(`const asks = [...document.querySelectorAll('#kanban .pc-ask')]; return asks.length === 1 && asks[0].closest('.pcard').dataset.id === '${ids.waiting}' && /Any reply\\?/.test(asks[0].textContent);`), await js(`return document.querySelectorAll('#kanban .pc-ask').length + ' asking';`));
  await js(`document.querySelector('#kanban .pc-ask [data-reply="no"]').click(); return 1;`); await sleep(900);
  const t1 = (await api(B, '/api/meta')).data.tracking[ids.waiting];
  check('"Not yet" stops the question for a week without moving the role or its date', !!t1.askedAt && !t1.replied && t1.status === 'contacted' && t1.at === t0.at && await js(`return !document.querySelector('#kanban .pc-ask') && location.hash === '#pipeline';`), JSON.stringify(t1));
  check('...and offers a follow-up prompt', await js(`return [...document.querySelectorAll('#toasts .toast button')].some(b => b.textContent === 'Follow-up prompt');`));
  await js(`[...document.querySelectorAll('#toasts .toast button')].find(b => b.textContent === 'Follow-up prompt')?.click(); return 1;`); await sleep(900);
  check('the follow-up prompt opens, saying how long ago', await js(`return document.querySelector('#promptDlg').open && /follow-up email/.test(document.querySelector('#promptText').value) && /9 days ago/.test(document.querySelector('#promptText').value);`), await js(`return document.querySelector('#promptText').value.replace(/\\s+/g, ' ').slice(0, 120);`));
  await js(`document.querySelector('#promptClose').click(); return 1;`); await sleep(300);
  await api(B, '/api/track', { id: ids.waiting, status: 'contacted', reply: 'yes' });
  const t2 = (await api(B, '/api/meta')).data.tracking[ids.waiting];
  check('"Yes" records the reply, and the date the role was written to stays', !!t2.replied && !t2.askedAt && t2.at === t0.at);
  await api(B, '/api/track', { id: ids.waiting, status: 'contacted', note: 'a note' });
  check('adding a note does not restart the clock', (await api(B, '/api/meta')).data.tracking[ids.waiting].at === t0.at);
  await api(B, '/api/track', { id: ids.waiting, status: 'applied' });
  const t3 = (await api(B, '/api/meta')).data.tracking[ids.waiting];
  check('moving the role to another stage starts a new date and clears the answer', t3.at !== t0.at && !t3.replied && !t3.askedAt);  const moved = await js(`const card = document.querySelector('#kanban .col[data-st="saved"] .pcard'); if (!card) return 'no saved card'; const id = card.dataset.id; const dt = new DataTransfer(); card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt })); const col = document.querySelector('#kanban .col[data-st="interview"]'); col.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt })); col.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); await w(1200); const ok = !!document.querySelector('#kanban .col[data-st="interview"] .pcard[data-id="' + id + '"]'); [...document.querySelectorAll('#toasts .toast button')].find(b => b.textContent === 'Undo')?.click(); await w(900); return ok;`);
  check('dragging a card to Interviewing moves it', moved === true, String(moved));
  // settings
  await key('g'); await key('t'); await sleep(900);
  // Settings is in five groups, as tabs, in place of the 21 section buttons (design/mockup-10-settings.html): the
  // checks of the old section list now read the tabs. A group is opened by its tab; a check of a card opens its group.
  const openGroup = g => js(`document.querySelector('#setTabs [data-group="${g}"]').click(); await w(300); return 1;`);
  check('settings has its groups as tabs, You first', await js(`const b = [...document.querySelectorAll('#setTabs button')]; return b.length === 5 && b[0].textContent === 'You';`), await js(`return [...document.querySelectorAll('#setTabs button')].map(b => b.textContent).join(', ');`));
  check('Settings has one sidebar: its groups are a row across the top, all in view, and the cards get the whole width', await js(`const nav = document.querySelector('#setTop'), sc = document.querySelector('#setScroll'), view = document.querySelector('#v-settings'); const n = nav.getBoundingClientRect(), s = sc.getBoundingClientRect(); return n.bottom <= s.top + 1 && nav.scrollWidth <= nav.clientWidth + 1 && s.left - view.getBoundingClientRect().left < 60 && s.width >= view.getBoundingClientRect().width * 0.9 && [...nav.querySelectorAll('button, input')].every(b => { const r = b.getBoundingClientRect(); return r.left >= n.left - 1 && r.right <= n.right + 1; });`));
  const sidePart = await js(`const sw = document.querySelector('[data-side="signals"]'); const link = document.querySelector('.nav a[data-view="signals"]'); const was = getComputedStyle(link).display; sw.click(); await w(200); const off = getComputedStyle(link).display; const kept = localStorage.getItem('lk2.sideHide'); sw.click(); await w(200); return { was, off, kept, back: getComputedStyle(link).display, none: !document.querySelector('[data-side="jobs"], [data-side="settings"]') };`);
  check('a screen can be switched out of the sidebar and back again; Jobs and Settings always stay', sidePart.was !== 'none' && sidePart.off === 'none' && /signals/.test(sidePart.kept || '') && sidePart.back !== 'none' && sidePart.none, JSON.stringify(sidePart));
  // (measured group by group: a switch in a group that is not open is not drawn, so it has no size)
  check('every on/off setting is drawn as one control, a switch, and the "learns from you" switch has no tick box inside it', await js(`const boxes = []; for (const t of document.querySelectorAll('#setTabs button')) { t.click(); await w(200); for (const b of document.querySelectorAll('#v-settings label.check input[type=checkbox]')) if (!b.closest('.sx-off, [hidden]')) boxes.push({ a: getComputedStyle(b).appearance, w: b.getBoundingClientRect().width, h: b.getBoundingClientRect().height }); } document.querySelector('#setTabs button').click(); await w(200); const sw = document.querySelector('#learnToggle'); return boxes.length >= 8 && boxes.every(b => b.a === 'none' && Math.round(b.w) === 44 && Math.round(b.h) === 26) && sw.matches('input.switch') && !sw.querySelector('input') && sw.parentElement.querySelectorAll('input').length === 1;`), await js(`const b = document.querySelector('#v-settings label.check input[type=checkbox]'); return getComputedStyle(b).appearance + ' ' + Math.round(b.getBoundingClientRect().width) + 'px';`));
  // the switch's knob sits in the middle of its track: the same gap above and below, and the same gap at the far end
  // when on as at the near end when off, in whole pixels (the old .switch kept the input's border and padding, which put
  // the knob 1 px low and 1 px from the right end). Measured from the drawn geometry with the slide turned off.
  const knob = await js(`const st = document.createElement('style'); st.textContent = '*,*::after{transition:none!important}'; document.head.append(st);
    const out = [];
    for (const t of document.querySelectorAll('#setTabs button')) { t.click(); await w(150); // group by group (one not open is not drawn)
    for (const el of document.querySelectorAll('#v-settings .switch, #v-settings label.check input[type=checkbox]')) {
      const r = el.getBoundingClientRect(); if (!r.width) continue; const was = el.checked; const g = [];
      for (const on of [false, true]) { el.checked = on; const cs = getComputedStyle(el), a = getComputedStyle(el, '::after'); const m = new DOMMatrix(a.transform === 'none' ? undefined : a.transform);
        const x = parseFloat(cs.borderLeftWidth) + parseFloat(a.left) + m.m41, y = parseFloat(cs.borderTopWidth) + parseFloat(a.top) + m.m42, kw = parseFloat(a.width), kh = parseFloat(a.height);
        g.push({ l: x, r: r.width - x - kw, t: y, b: r.height - y - kh }); }
      el.checked = was; out.push({ id: el.id || el.name || el.dataset.side || el.dataset.exp || '?', w: r.width, h: r.height, off: g[0], on: g[1] });
    } }
    document.querySelector('#setTabs button').click(); st.remove(); return out;`);
  const badKnob = Array.isArray(knob) ? knob.filter(k => [k.off, k.on].some(g => g.t !== g.b || g.t !== k.off.l || Object.values(g).some(v => v % 1)) || k.off.l !== k.on.r || k.off.r !== k.on.l || k.w % 1 || k.h % 1) : ['threw'];
  check('every switch’s knob is centred in its track: equal gaps above and below, and the same gap at either end, on and off, in whole pixels', Array.isArray(knob) && knob.length >= 10 && !badKnob.length, Array.isArray(knob) ? `${knob.length} switches; ${badKnob.length ? 'off centre: ' + JSON.stringify(badKnob[0]) : `gap ${knob[0].off.t}px all round`}` : knob);
  // one-click Clear, and its Undo
  const cleared = await js(`const f = document.querySelector('#profileForm'); const before = { name: f.name.value, skills: document.querySelectorAll('#skillChips .chip').length }; document.querySelector('[data-clear="profile"]').click(); await w(1500); const mid = { name: f.name.value, skills: document.querySelectorAll('#skillChips .chip').length, saved: (await (await fetch('/api/meta')).json()).settings.profile.skills.length, tracked: Object.keys((await (await fetch('/api/meta')).json()).tracking || {}).length }; const undo = [...document.querySelectorAll('#toasts .toast')].find(t => /Profile cleared/.test(t.textContent))?.querySelector('button'); undo?.click(); await w(1500); return { before, mid, hadUndo: !!undo, after: { name: f.name.value, skills: document.querySelectorAll('#skillChips .chip').length } };`);
  check('"Clear profile" empties the profile in one click and leaves the pipeline alone', cleared.before.skills >= 3 && cleared.mid.name === '' && cleared.mid.skills === 0 && cleared.mid.saved === 0 && cleared.mid.tracked >= 1, JSON.stringify(cleared.mid));
  check('...and Undo puts every field back', cleared.hadUndo && cleared.after.name === cleared.before.name && cleared.after.skills === cleared.before.skills, JSON.stringify(cleared.after));
  const aiCard = await js(`const f = document.querySelector('#aiForm'); if (!f) return 'no card'; document.querySelector('#aiTest').click(); await w(700); return { style: f.matches('form.card.form[data-nav="AI"]') && !!f.querySelector('.card-h h3') && !!f.querySelector('.form-foot'), nav: f.dataset.group === 'ai' && document.querySelector('#setTabs [data-group="ai"]').textContent === 'AI and your agent', key: f.geminiKey.type === 'password' && f.geminiKey.value === '', model: [...f.aiModel.options].some(o => o.value === 'gemini-3.5-flash-lite'), budget: document.querySelector('#chooseCard').aiBudget.type === 'number' && /Daily AI limit/.test(document.querySelector('#keyChoice').textContent), sw: !document.querySelector('#smartAlerts, input[name=smartAlerts]') && !/Only tell me about roles that fit my profile/.test(document.body.textContent) /* the switch is gone (R-4.8-01) */, said: /Never your résumé, email, phone or links\\. The key stays on this computer\\./.test(f.textContent) && /Your résumé, profile, email address, phone number and links are never sent\\..*The key is kept on this computer\\./.test(document.querySelector('#guideCard').textContent), clear: !!f.querySelector('[data-clear="ai"]'), test: document.querySelector('#aiMsg').textContent };`);
  // the rebuilt Settings: the daily limit counts Gemini requests, so it sits by the API key (still saved through How
  // roles are chosen); what is sent is one short line here and in full in the guide. (Merged with the alerts work:
  // "Only tell me about roles that fit my profile" is gone everywhere, R-4.8-01, so When to alert no longer holds it.)
  check('Settings has an AI card in the Phone alerts style: hidden key, model, the daily limit, Test key, what is sent, and Clear; no "only roles that fit" switch anywhere', aiCard && aiCard.style && aiCard.nav && aiCard.key && aiCard.model && aiCard.budget && aiCard.sw && aiCard.said && aiCard.clear && /Set a Gemini key first/.test(aiCard.test), JSON.stringify(aiCard));
  // the daily limit's "Saved" shows beside it, in the AI card, not in How roles are chosen (a card in another group)
  const budgetSay = await js(`const i = document.querySelector('#chooseCard').aiBudget, was = i.value; document.querySelector('#chMsg').textContent = ''; document.querySelector('#aiMsg').textContent = '';
    i.value = String(Number(was) + 1); i.dispatchEvent(new Event('change', { bubbles: true })); await w(1200); const r = { ai: document.querySelector('#aiMsg').textContent, ch: document.querySelector('#chMsg').textContent, saved: (await (await fetch('/api/ai')).json()).budget, want: Number(was) + 1 };
    i.value = was; i.dispatchEvent(new Event('change', { bubbles: true })); await w(1200); r.back = (await (await fetch('/api/ai')).json()).budget === Number(was); return r;`);
  check('...changing Daily AI limit saves it and says Saved beside it, in the AI card, and nothing in How roles are chosen', budgetSay.ai === 'Saved' && budgetSay.ch === '' && budgetSay.saved === budgetSay.want && budgetSay.back, JSON.stringify(budgetSay));
  check('Phone alerts and LinkedIn searches have a one-click Clear too', await js(`return !!document.querySelector('#pushForm [data-clear="alerts"]') && !!document.querySelector('#liForm [data-clear="linkedin"]');`));
  // How loud: one row per kind with ntfy's five steps on the "Your progress" stepper (R-4.8-12), saved as clicked, one help
  // line for the card that follows the step; a test per row
  // (changed for R-4.8-12: the five-button .seg became the stepper, and the help line under each row one shared line; for
  // R-4.8-08: the kind 'apply' is 'fit', "Roles that clearly fit you")
  // the rebuilt Settings (mock-up 10): How loud is its own card in Alerts, each kind's steps on the same line as its name,
  // "Send a test" for short (its title says "at this level"); the notes about the phone's tones moved into the guide,
  // behind a "More in the guide" link. (Merged: the alerts work's stepper and its one help line, #loudHelp, in that card.)
  await openGroup('alerts');
  const loud = await js(`const rows = [...document.querySelectorAll('#loudRows [data-loud]')]; const row = k => document.querySelector('#loudRows [data-loud="' + k + '"]'); const guide = document.querySelector('#guideCard').textContent, card = document.querySelector('#loudCard');
    const across = r => { const s = r.querySelector('.stepper').getBoundingClientRect(), b = r.querySelector('b').getBoundingClientRect(); return s.top < b.bottom && s.bottom > b.top && s.left > b.left; };
    const first = { n: rows.length, kinds: rows.map(s => s.dataset.loud).join(), names: rows.map(r => r.querySelector('b').textContent).join('|'), labels: [...row('other').querySelectorAll('.stepper button')].map(b => b.textContent).join('|'), allDefault: rows.every(r => r.querySelector('.stepper button.on')?.dataset.v === 'default'), stepper: rows.every(r => r.querySelectorAll('.stepper.loud-steps').length === 1 && !r.querySelector('.seg')), inline: rows.every(across), done: [...row('other').querySelectorAll('.stepper button.done')].map(b => b.dataset.v).join(), oneHelp: card.querySelectorAll('.loud-help').length === 1 && !document.querySelector('#loudRows .loud-help') && card.contains(document.querySelector('#loudHelp')), help0: document.querySelector('#loudHelp').textContent, tests: rows.map(r => r.querySelector('[data-loud-test]')?.textContent + '/' + r.querySelector('[data-loud-test]')?.title).join('|'), said: /the loudest of its kinds/.test(guide) && /The exact tone and vibration for each step are set in the ntfy app on your phone\\./.test(guide) && /Channel settings/.test(guide) && /The tone itself is set in the ntfy app/.test(card.textContent) && !!card.querySelector('[data-guide="Phone alerts"]') && !/buzz/i.test(card.textContent + document.querySelector('#pushForm').textContent) };
    const helps = []; for (const v of ['min', 'low', 'high', 'max']) { row('intern').querySelector('[data-v="' + v + '"]').click(); await w(900); helps.push(document.querySelector('#loudHelp').textContent); }
    const saved = (await (await fetch('/api/meta')).json()).settings.loudness; const shown = row('intern').querySelector('.stepper button.on')?.dataset.v; const doneMax = [...row('intern').querySelectorAll('.stepper button.done')].map(b => b.dataset.v).join();
    row('intern').querySelector('[data-loud-test]').click(); await w(900); const test = document.querySelector('#loudMsg').textContent;
    row('intern').querySelector('[data-v="default"]').click(); await w(1200);
    return { ...first, helps, saved: saved.intern, others: saved.other, shown, doneMax, back: (await (await fetch('/api/meta')).json()).settings.loudness.intern, test };`);
  check('Phone alerts has How loud: a row per kind with one stepper of five steps, Min, Low, Default, High, Max, all Default at first (the steps before it shown as done), on the same line as its name, and the fixed note about the phone in the guide', loud.n === 5 && loud.kinds === 'fit,funded,intern,other,digest' && loud.names === 'Roles that clearly fit you|Roles at recently funded companies|Internships|Roles from your saved views that are not clear fits|A push for several roles at once' && loud.labels === 'Min|Low|Default|High|Max' && loud.allDefault && loud.stepper && loud.inline && loud.done === 'min,low' && loud.said, JSON.stringify(loud));
  check('...one line of help for the card, that follows the step chosen', loud.oneHelp && loud.help0 === 'Default: A short vibration and your phone\'s normal sound.' && JSON.stringify(loud.helps) === JSON.stringify(['Min: No sound or vibration; tucked away at the bottom of your notifications.', 'Low: No sound or vibration.', 'High: A longer vibration and sound.', 'Max: Very long vibration bursts and may pop up over what you are doing.']), JSON.stringify([loud.oneHelp, loud.help0, loud.helps]));
  check('...a choice saves as it is clicked, for that kind only (Max included)', loud.saved === 'max' && loud.shown === 'max' && loud.doneMax === 'min,low,default,high' && loud.others === 'default' && loud.back === 'default', JSON.stringify(loud));
  check('...and each row has Send a test (at this level), which with no topic set says so and sends nothing', loud.tests === Array(5).fill('Send a test/Send a test at this level').join('|') && /Set an ntfy topic first/.test(loud.test), loud.test);
  const bell = await js(`document.querySelector('.views [data-bell], [data-bell]').click(); await w(500); const d = document.querySelector('#bellDlg'); const r = { open: d.open, labels: [...d.querySelectorAll('#bellLoudSeg button')].map(b => b.textContent).join('|'), on: d.querySelector('#bellLoudSeg button.on')?.dataset.v, help: d.querySelector('#bellLoudHelp').textContent, test: d.querySelector('#bellTest').textContent };
    d.querySelector('#bellLoudSeg [data-v="max"]').click(); await w(200); r.after = { on: d.querySelector('#bellLoudSeg button.on')?.dataset.v, value: d.querySelector('#bellForm').loud.value, help: d.querySelector('#bellLoudHelp').textContent }; d.close('cancel'); return r;`);
  check('a saved view’s alerts offer the same scale, As in Settings first, with its help and Send a test at this level', bell?.open && bell.labels === 'As in Settings|Min|Low|Default|High|Max' && (bell.on === '' || bell.on === 'high') && bell.test === 'Send a test at this level' && bell.after.on === 'max' && bell.after.value === 'max' && /Very long vibration bursts/.test(bell.after.help), JSON.stringify(bell));
  // When to alert (R-4.8-07): the daily number and quiet hours, one row each, saved as they change; quiet hours off at first (D22)
  const when = await js(`const f = document.querySelector('#whenForm'); if (!f) return null; const meta = async () => (await (await fetch('/api/meta')).json()).settings;
    const r = { card: f.matches('form.card.form[data-nav="When to alert"]') && f.dataset.group === 'alerts' /* (merged: in the Alerts group, in place of the old section list) */ && document.querySelectorAll('[data-nav="When to alert"]').length === 1 && !f.querySelector('[name=smartAlerts]'), rows: f.querySelectorAll('.pref').length, daily: f.querySelector('#alertDaily').value, quietOff: !document.querySelector('#quietOn').checked && document.querySelector('#quietHours').hidden, noQuietInPhone: !document.querySelector('#pushForm [name="quietHours"]') };
    const d = f.querySelector('#alertDaily'); d.value = '5'; d.dispatchEvent(new Event('change', { bubbles: true })); await w(900); r.dailySaved = (await meta()).alertDaily;
    d.value = '0'; d.dispatchEvent(new Event('change', { bubbles: true })); await w(900); r.zero = (await meta()).alertDaily;
    document.querySelector('#quietOn').click(); await w(900); r.on = (await meta()).quietHours; r.shown = !document.querySelector('#quietHours').hidden;
    const q = document.querySelector('#quietHours'); q.value = 'late'; q.dispatchEvent(new Event('change', { bubbles: true })); await w(900); r.badHint = document.querySelector('#quietHint').textContent;
    document.querySelector('#quietOn').click(); await w(900); r.off = (await meta()).quietHours;
    d.value = '3'; d.dispatchEvent(new Event('change', { bubbles: true })); await w(900); r.back = (await meta()).alertDaily; return r;`);
  check('Settings has When to alert: alerts with sound a day (3 at first; 0 for no limit) and quiet hours (off at first), one row each, saved as they change', when && when.card && when.rows === 2 && when.daily === '3' && when.quietOff && when.noQuietInPhone && when.dailySaved === 5 && when.zero === 0 && when.back === 3, JSON.stringify(when));
  check('...quiet hours switched on start at 22:00-07:00; text that cannot be read says so; switched off they are none', when?.on === '22:00-07:00' && when.shown && /I could not read that; use 22:00-07:00/.test(when.badHint) && when.off === '', JSON.stringify(when));
  // Recent alerts (R-4.8-10): every row, by day, each with its company, its role, why, and what happened to it
  const recent = await js(`await w(300); const box = document.querySelector('#alertLog'); const rows = [...box.querySelectorAll('.alert-row')];
    const c = document.querySelector('#alertsCard'); return { n: rows.length, states: rows.map(r => r.querySelector('.alert-state')?.textContent), links: rows.every(r => r.querySelectorAll('a.link').length === 2), why: rows.every(r => /^Why: /.test(r.querySelector('small')?.textContent || '')), days: box.querySelectorAll('.alert-day').length, note: document.querySelector('#alertNote').textContent, card: c.dataset.group === 'alerts' && c.dataset.wide === '2' };`);
  check('Recent alerts lists every row with its company and role as links, why, and its state: sent, in a digest, in a roundup, waiting, held, expired, taken down, app only, not sent again', recent && recent.n === 9 && recent.links && recent.why && recent.days >= 2 && JSON.stringify(recent.states) === JSON.stringify(['Sent to phone', 'In a digest with 2 others', 'In a roundup with 3 others', 'Waiting: one alert with sound an hour', 'Held for the roundup after quiet hours', 'Expired before the roundup (24 hours old)', 'Not sent: the employer took this role down', 'Shown in the app only (phone not connected)', 'Not sent again: alerted in the last 30 days']) && recent.note === '9 in the last 30 days · Phone not connected yet', JSON.stringify(recent));
  check('...in its two-column card in Alerts', recent?.card, JSON.stringify(recent?.card));
  const g = await js(`const t = document.querySelector('#phoneTrouble'); if (!t) return null; const d = t.closest('details'); return { in: d.querySelector('summary').textContent, after: !!t.previousElementSibling && t.previousElementSibling.tagName === 'OL', head: t.querySelector('b').textContent, items: [...t.querySelectorAll('li > b')].map(b => b.textContent), links: [...t.querySelectorAll('[data-to]')].map(b => b.dataset.to), text: t.textContent };`);
  check('the Guide has the phone alert steps and then "If it is not working": nothing arrives, Samsung, "triggered", cannot be reached, an old address; linked to Settings, Other devices; no em dash', g && g.in === 'Phone alerts' && g.after && g.head === 'If it is not working' && g.items.length === 5 && /Nothing arrives/.test(g.items[0]) && /If the levels all sound the same on a Samsung phone, this is the fix/.test(g.items[1]) && /triggered/.test(g.items[2]) && /cannot be reached/.test(g.items[3]) && g.links.includes('devCard') && /Manage notification categories for each app/.test(g.text) && /VirtualBox, WSL or a VPN/.test(g.text) && !/—/.test(g.text) && await js(`return !!document.querySelector('#guideCard [data-to="pushForm"]');`), JSON.stringify(g));
  check('Settings has a Guide with a section for each part of Lookout', await js(`const g = document.querySelector('#guideCard'); return document.querySelector('#setGuide')?.textContent === 'Guide' && g.dataset.group === 'guide' && g.querySelectorAll('details').length >= 12 && !g.querySelector('details[open]');`), await js(`return [...document.querySelectorAll('#guideCard summary')].map(x => x.textContent).join(', ');`));
  const pics = await js(`const imgs = [...document.querySelectorAll('#guideCard figure img')]; const res = await Promise.all(imgs.map(i => fetch(i.getAttribute('src')).then(r => r.ok && (r.headers.get('content-type') || '').includes('image/webp')))); return { n: imgs.length, ok: res.every(Boolean), alts: imgs.every(i => i.alt.length > 10), keyed: [...document.querySelectorAll('#guideCard figure:not(.g-phone)')].every(f => f.querySelectorAll('.g-key li').length >= 3) };`);
  check('the guide has a picture for each screen, each with its numbered list', pics.n >= 9 && pics.ok && pics.alts && pics.keyed, JSON.stringify(pics));
  check('the guide explains opening Lookout on a phone, and says there is no phone app', await js(`const t = document.querySelector('#guideCard').textContent; return /Lookout on your phone or tablet/.test(t) && /There is no separate phone app/.test(t) && /Add to Home screen/.test(t);`));
  const dev = await js(`const sw = document.querySelector('#lanToggle'); return { there: !!sw, shown: !document.querySelector('#devCard').hidden, locked: sw?.disabled, note: document.querySelector('#lanNote').textContent, nav: document.querySelector('#devCard').dataset.group === 'app' };`);
  check('Other devices is always in Settings with its switch (locked here: the test scanner is started for this computer only)', dev.there && dev.shown && dev.nav && dev.locked && /HOST/.test(dev.note), JSON.stringify(dev));
  const lanNo = await api(B, '/api/access/lan', { on: true });
  check('...and the scanner refuses to open itself to the network when it was started for this computer only', lanNo.status === 400 && /HOST/.test(lanNo.data.error || '') && (await api(B, '/api/access')).data.lan === false, JSON.stringify(lanNo.data));
  check('the guide says what leaves the computer (no font from anywhere, Gemini only with a key) and that the match is not a chance of a job', await js(`const t = document.querySelector('#guideCard').textContent; return /What does go out/.test(t) && !/Google Fonts/.test(t) && /no font is downloaded/.test(t) && /only after you enter a key/.test(t) && /With no key, nothing goes to any AI service/.test(t) && /not a chance of getting the job/.test(t) && !/Lookout does not contact any AI service/.test(t);`));
  // (was: clicking a section button scrolls to its card; now a tab opens its group, at the top, with its first card first)
  await openGroup('you'); await js(`document.querySelector('#setScroll').scrollTop = 400; return 1;`); await openGroup('alerts');
  check('clicking a group opens it at the top, Phone alerts first, and marks its tab', await js(`const top = document.querySelector('#pushForm').getBoundingClientRect().top - document.querySelector('#setScroll').getBoundingClientRect().top; return Math.abs(top) < 60 && document.querySelector('#setScroll').scrollTop === 0 && document.querySelector('#setTabs button.on').textContent === 'Alerts' && document.querySelector('#setTabs button.on').getAttribute('aria-selected') === 'true' && getComputedStyle(document.querySelector('#profileForm')).display === 'none';`));
  await openGroup('app');
  check('Updates card shows the version', String(await js(`return document.querySelector('#updVersion').textContent;`)).includes('Lookout ' + VER));
  { // 3.0.0: the project's repository may be private or out of reach; a failed check is one plain line, nothing else
    const upd = await js(`document.querySelector('#updCheck').click(); for (let i = 0; i < 80 && document.querySelector('#updCheck').disabled; i++) await new Promise(r => setTimeout(r, 100)); return { line: document.querySelector('#updChecked').textContent, rel: document.querySelector('#updRelease').textContent, eng: !!document.querySelector('#engUpd'), banners: document.querySelectorAll('.banner:not([hidden]), .toast.err').length };`);
    check('a failed update check (no connection here) says "Could not check for updates" with the reason in a short phrase, that the bundled lists are in use, and claims no "latest version" or new release',/Could not check for updates: no connection to GitHub\. The lists that came with Lookout are in use\./.test(upd.line) && !/latest version/.test(upd.rel) && !upd.eng, JSON.stringify(upd));
  }
  check('Your data shows the database file', await js(`return /lookout\\.db/.test(document.querySelector('#dataFile').textContent);`));
  // ---------------------------------------------------------------- Settings across the whole window (design/mockup-10-settings.html)
  {
    const tabs = await js(`return [...document.querySelectorAll('#setTabs button')].map(b => b.dataset.group + ':' + b.textContent).join('|');`);
    check('Settings: five groups, most needed first (You, AI and your agent, Alerts, Where roles come from, This app), then the Guide as a link, then Find a setting on the right', tabs === 'you:You|ai:AI and your agent|alerts:Alerts|sources:Where roles come from|app:This app' && await js(`const g = document.querySelector('#setGuide'), f = document.querySelector('#setFind').closest('.sx-find'), t = document.querySelector('#setTabs'); return g.classList.contains('link') && g.getBoundingClientRect().left >= t.getBoundingClientRect().right - 1 && f.getBoundingClientRect().left >= g.getBoundingClientRect().right;`), tabs);
    // which card is in which group, in order (cards from other branches, not listed here, are left out of this comparison)
    // (merged: When to alert keeps the alerts work's id, whenForm, in place of whenCard; Keeping the rules sharp, tuneCard,
    // from the tuning review, is in AI and your agent where SET_CARDS put it)
    const EXPECT = { you: ['profileForm', 'learnCard', 'chooseCard', 'kwCard', 'rulesCard', 'baseCard', 'notCsCard'], ai: ['aiForm', 'aiCanCard', 'applyCard', 'tuneCard', 'agChCard'], alerts: ['pushForm', 'loudCard', 'whenForm', 'alertsCard'], sources: ['srcCard', 'liForm', 'readForm', 'blockedCard'], app: ['devCard', 'extCard', 'apprCard', 'updCard', 'dataCard', 'keysCard'], guide: ['guideCard'] };
    const seen = await js(`const out = {}; for (const b of [...document.querySelectorAll('#setTabs button'), document.querySelector('#setGuide')]) { b.click(); await w(250); out[b.dataset.group || 'guide'] = [...document.querySelectorAll('#setScroll > [data-nav]')].filter(c => !c.classList.contains('sx-off')).sort((a, c) => (+a.style.order) - (+c.style.order)).map(c => c.id); } return out;`);
    const known = new Set(Object.values(EXPECT).flat());
    const seenKnown = Object.fromEntries(Object.entries(seen).map(([g, l]) => [g, l.filter(id => known.has(id))]));
    check('...each group shows its own cards, in order: Profile first in You, Connect your agent first in AI and your agent', JSON.stringify(seenKnown) === JSON.stringify(EXPECT), JSON.stringify(seen));
    const cards = await js(`return [...document.querySelectorAll('#setScroll > [data-nav]')].map(c => c.id + ':' + c.dataset.group);`);
    check('every card in Settings is in the map of groups (SET_CARDS in app.js): each has its group, and the page reported none missing from the map', cards.length >= 26 && cards.every(x => /^\w+:(you|ai|alerts|sources|app|guide)$/.test(x)) && !pageWarnings.some(x => /not in SET_CARDS/.test(x)), JSON.stringify([cards.length, cards.filter(x => !/:(you|ai|alerts|sources|app|guide)$/.test(x)), pageWarnings.filter(x => /SET_CARDS/.test(x))]));
    const probe = await js(`const c = document.createElement('div'); c.className = 'card'; c.id = 'sxProbeCard'; c.dataset.nav = 'Probe'; c.innerHTML = '<div class="card-h"><h3>Probe</h3></div>'; document.querySelector('#setScroll').append(c); await w(300); document.querySelector('#setTabs [data-group="app"]').click(); await w(300);
      const shown = [...document.querySelectorAll('#setScroll > [data-nav]')].filter(x => !x.classList.contains('sx-off')).sort((a, b) => (+a.style.order) - (+b.style.order)).map(x => x.id); c.remove(); return { group: c.dataset.group, last: shown.at(-1) };`);
    check('...a card missing from the map still shows, last in This app, and the console names it', probe.group === 'app' && probe.last === 'sxProbeCard' && pageWarnings.some(x => /"sxProbeCard" is not in SET_CARDS/.test(x)), JSON.stringify([probe, pageWarnings.slice(-2)]));
    // columns: three on a wide window, two below 1,600 px, one below 1,100 px and on a phone; nothing wider than the screen
    const cols = []; let wide = [];
    for (const [wd, ht] of [[1900, 1000], [1400, 900], [1000, 800], [420, 860]]) {
      await br.send('Emulation.setDeviceMetricsOverride', { width: wd, height: ht, deviceScaleFactor: 1, mobile: wd < 500 }); await sleep(600);
      cols.push(await js(`return getComputedStyle(document.querySelector('#setScroll')).gridTemplateColumns.split(' ').length;`));
      // (the data file's and the extension's paths are as long as the folder Lookout sits in: a long one must fit a phone too)
      if (wd === 420) await js(`document.querySelector('#dataFile').textContent = 'C:\\\\Users\\\\somebody-with-a-long-name\\\\Downloads\\\\Lookout-windows-the-newest-one\\\\Lookout\\\\data\\\\lookout.db'; document.querySelector('#extFolder').textContent = '/Users/somebody_with_a_long_name/Downloads/Lookout_the_newest_one/Lookout/extension'; return 1;`);
      if (wd === 420) wide = await js(`const out = []; const name = e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.split(' ')[0] : ''); for (const b of document.querySelectorAll('#setTabs button')) { b.click(); await w(250); const s = document.querySelector('#setScroll'); if (document.documentElement.scrollWidth <= innerWidth + 1 && s.scrollWidth <= s.clientWidth + 1) continue; const edge = s.getBoundingClientRect().left + s.clientWidth; const over = [...s.querySelectorAll('*')].filter(e => e.getClientRects().length && e.getBoundingClientRect().right > edge + .5); out.push([b.dataset.group, document.documentElement.scrollWidth, s.scrollWidth, s.clientWidth, ...over.slice(-6).map(e => name(e) + ' +' + (e.getBoundingClientRect().right - edge).toFixed(1) + (e.children.length ? '' : ' "' + e.textContent.trim().slice(0, 40) + '"'))].join(' | ')); } for (const b of document.querySelectorAll('#setTabs button')) if (b.getBoundingClientRect().right > innerWidth + 1) out.push('tab ' + b.dataset.group); return out;`);
    }
    await br.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(500);
    check('the cards are in three columns at 1,900 px, two at 1,400 px, one at 1,000 px and at 420 px; on a phone every group and every tab fits the screen', cols.join() === '3,2,1,1' && !wide.length, `${cols.join()} ${JSON.stringify(wide)}`);
    // a link to a card from anywhere (data-to) opens the card's group and scrolls to it
    await js(`location.hash = '#jobs'; return 1;`); await sleep(900);
    const dt = await js(`const a = document.createElement('a'); a.href = '#'; a.dataset.to = 'keysCard'; a.textContent = 'Keyboard'; document.querySelector('#v-jobs').append(a); a.click(); a.remove(); await w(1200);
      const s = document.querySelector('#setScroll'), top = document.querySelector('#keysCard').getBoundingClientRect().top - s.getBoundingClientRect().top;
      return { hash: location.hash, tab: document.querySelector('#setTabs button.on')?.textContent, top: Math.round(top), atEnd: s.scrollTop + s.clientHeight >= s.scrollHeight - 2, h: s.clientHeight };`);
    check('a link to a card (data-to) from another screen opens Settings at that card\'s group, scrolled to it (Keyboard, last in This app)', dt.hash === '#settings' && dt.tab === 'This app' && (Math.abs(dt.top) < 80 || (dt.atEnd && dt.top >= 0 && dt.top < dt.h)), JSON.stringify(dt));
    await openGroup('alerts');
    const dg = await js(`document.querySelector('#guideCard [data-to="devCard"]').click(); await w(800); const top = document.querySelector('#devCard').getBoundingClientRect().top - document.querySelector('#setScroll').getBoundingClientRect().top; const r = { tab: document.querySelector('#setTabs button.on')?.textContent, top: Math.round(top) }; history.back(); await w(700); r.back = document.querySelector('#setTabs button.on')?.textContent; return r;`);
    check('...and one inside Settings (the guide\'s link to Other devices) opens This app there; Back returns to the group it was made from', dg.tab === 'This app' && Math.abs(dg.top) < 80 && dg.back === 'Alerts', JSON.stringify(dg));
    // Find a setting
    await openGroup('you');
    const fd = await js(`const i = document.querySelector('#setFind'); i.focus(); i.value = 'quiet hours'; i.dispatchEvent(new Event('input')); await w(500);
      const f = document.querySelector('#whenForm'), row = f.quietHours.closest('.pref'), other = f.alertDaily.closest('.pref'), where = row.querySelector('.sx-where'), shown = el => getComputedStyle(el).display !== 'none';
      const r = { head: document.querySelector('#setFoundH').textContent, cards: [...document.querySelectorAll('#setScroll > *')].filter(shown).map(c => c.id).join(), row: shown(row), where: where?.textContent, tab: document.querySelector('#setTabs button.on')?.textContent || '', server: shown(other) };
      where.click(); await w(900);
      const s = document.querySelector('#setScroll'), top = row.getBoundingClientRect().top - s.getBoundingClientRect().top;
      Object.assign(r, { after: document.querySelector('#setTabs button.on')?.textContent, left: i.value, inView: top > -5 && top < s.clientHeight - 20, serverBack: shown(other), links: document.querySelectorAll('#setScroll .sx-where').length }); return r;`);
    // (merged: quiet hours moved from Phone alerts to When to alert, R-4.8-07, a row with no Save of its own; Recent alerts,
    // a card with no rows, also matches while its list holds a role "Held for the roundup after quiet hours")
    check('Find a setting: typing, with You open, finds a setting in Alerts: only the matching row of its card is shown, its group beside it, no tab marked', /^\d settings? match(es)? “quiet hours”$/.test(fd.head) && fd.cards.startsWith('setFound,') && fd.cards.split(',').includes('whenForm') && !fd.cards.split(',').includes('pushForm') && fd.row && !fd.server && fd.where === 'Alerts' && fd.tab === '', JSON.stringify(fd));
    check('...the group beside it opens that group at that setting, and the search is cleared', fd.after === 'Alerts' && fd.left === '' && fd.inView && fd.serverBack && fd.links === 0, JSON.stringify(fd));
    const acc = await js(`const i = document.querySelector('#setFind'); const n = async q => { i.value = q; i.dispatchEvent(new Event('input')); await w(300); return document.querySelector('#setFoundH').textContent.replace(/“.*”/, ''); }; const a = await n('RÉSUMÉ'), b = await n('resume'), c = await n('Résumé');
      i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await w(300);
      return { a, b, c, value: i.value, found: getComputedStyle(document.querySelector('#setFound')).display, tab: document.querySelector('#setTabs button.on')?.textContent };`);
    check('...accents and case are ignored, across groups; Escape clears it and the open group is back', /^\d+ settings match $/.test(acc.a) && acc.a === acc.b && acc.b === acc.c && acc.value === '' && acc.found === 'none' && acc.tab === 'Alerts', JSON.stringify(acc));
    // every setting row can be found by its own name (a row: .pref, a label, a .list-row, a How loud row)
    const every = await js(`const i = document.querySelector('#setFind'); const miss = []; let n = 0;
      const nameOf = r => { const b = r.matches('[data-loud], .list-row') ? r.querySelector('b') : r.matches('.pref') ? (r.querySelector(':scope > span > b') || r.querySelector(':scope > span')) : r.matches('label.check') ? r.querySelector('span') : null; const t = b ? b.textContent : [...r.childNodes].filter(x => x.nodeType === 3).map(x => x.textContent).join(' '); return t.replace(/\\s+/g, ' ').trim(); };
      const cards = [...document.querySelectorAll('#setScroll > [data-nav]')].filter(c => c.id !== 'guideCard' && !c.hidden); const rows = [];
      for (const card of cards) { const all = [...card.querySelectorAll('.pref, .list-row, label, [data-loud]')].filter(r => !r.closest('[hidden], #ruleEdit, #kwTry, #runList, #scanOut, .try-out'));
        for (const r of all.filter(r => !all.some(o => o !== r && o.contains(r)))) { const name = nameOf(r); if (name) rows.push({ card, r, name }); } } // every name first, before a search adds its group links
      for (const { card, r, name } of rows) { n++; i.value = name; i.dispatchEvent(new Event('input')); if (getComputedStyle(r).display === 'none' || card.classList.contains('sx-off')) miss.push(card.id + ': ' + name); }
      i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return { n, miss };`);
    check('...every setting row in every group is found by its own name', every.n >= 80 && every.miss.length === 0, `${every.n} rows; not found: ${every.miss.slice(0, 6).join(' | ')}`);
    // Still to set up: only what is missing, each a link to its setting
    await openGroup('you');
    const strip = await js(`const m = await (await fetch('/api/meta')).json(), c = await (await fetch('/api/connect')).json(), ac = await (await fetch('/api/access')).json(); const items = [...document.querySelectorAll('#setSetup .sx-todo')].map(a => a.dataset.setup);
      const want = [ac.warning && 'tunnel', !(m.person?.country || m.settings.profile.country) && 'country', !c.connected && 'agent', !m.settings.ntfyTopic && 'phone'].filter(Boolean);
      const r = { items: items.join(), want: want.join(), top: document.querySelector('#setSetup').getBoundingClientRect().top - document.querySelector('#setScroll').getBoundingClientRect().top, linked: [...document.querySelectorAll('#setSetup .sx-todo')].every(a => !!document.getElementById(a.dataset.to)) };
      document.querySelector('#setSetup [data-setup="phone"]')?.click(); await w(900);
      r.tab = document.querySelector('#setTabs button.on')?.textContent; r.pushTop = Math.round(document.querySelector('#pushForm').getBoundingClientRect().top - document.querySelector('#setScroll').getBoundingClientRect().top); return r;`);
    check('Still to set up: at the top of You, it lists exactly what this person is missing, each a link to its setting', strip.items === strip.want && strip.items.includes('phone') && strip.top < 20 && strip.linked, JSON.stringify(strip));
    check('..."Phone alerts not set" opens Alerts at Phone alerts', strip.tab === 'Alerts' && Math.abs(strip.pushTop) < 80, JSON.stringify(strip));
    // with nothing missing (the page told a country, a topic and a connected agent; nothing is saved), nothing is listed
    const stub = (await br.send('Page.addScriptToEvaluateOnNewDocument', { source: `{ const of = window.fetch; window.fetch = async (u, o) => { const r = await of(u, o); const p = new URL(String(u), location.href).pathname; if ((o?.method || 'GET') !== 'GET' || (p !== '/api/meta' && p !== '/api/connect')) return r; const d = await r.json(); if (p === '/api/meta') { d.person = { ...(d.person || {}), country: 'India' }; d.settings.ntfyTopic = 'strip-check'; } else Object.assign(d, { connected: true, client: 'Claude Code', lastSeen: new Date().toISOString() }); return new Response(JSON.stringify(d), { status: r.status, headers: { 'content-type': 'application/json' } }); }; }` })).result?.identifier;
    await js(`location.hash = '#settings'; location.reload(); return 1;`); await sleep(2500); await waitFor(`document.querySelector('#setTabs button')`, 10000); await openGroup('you'); await sleep(1200);
    const none = await js(`return { n: document.querySelectorAll('#setSetup .sx-todo').length, shown: getComputedStyle(document.querySelector('#setSetup')).display !== 'none', first: [...document.querySelectorAll('#setScroll > *')].filter(c => getComputedStyle(c).display !== 'none').sort((a, b) => (+a.style.order) - (+b.style.order))[0]?.id };`);
    if (stub) await br.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: stub });
    await js(`location.reload(); return 1;`); await sleep(2500); await waitFor(`document.querySelector('#setTabs button')`, 10000);
    check('...and with nothing missing, nothing is listed: You starts with Profile', none.n === 0 && !none.shown && none.first === 'profileForm', JSON.stringify(none));
  }
  // experimental sources: unticked, ask before switching on, and "no" leaves them off
  check('Settings shows all eight experimental switches, LinkedIn first, every one unticked', await js(`const all = [...document.querySelectorAll('#srcCard [data-exp]')]; return all.map(e => e.dataset.exp).join() === 'linkedin,ycSite,wellfound,amazon-careers,apple-careers,bessemer,crv,peakxv' && all.every(e => !e.checked);`), await js(`return [...document.querySelectorAll('#srcCard [data-exp]')].map(e => e.dataset.exp + ':' + e.checked).join(' ');`));
  const inv = (await api(B, '/api/investors')).data.investors;
  check('thirteen investor pages are known, three of them experimental', inv.length === 13 && inv.filter(v => v.experimental).map(v => v.id).join() === 'bessemer,crv,peakxv');
  check('with "find new boards on my own" off (as in this test data), no investor page is read', inv.every(v => !v.on));
  await api(B, '/api/settings', { discover: true });
  const inv2 = (await api(B, '/api/investors')).data.investors;
  check('with it on, the ten are read and the three forbidden ones still are not', inv2.filter(v => v.on).length === 10 && inv2.filter(v => v.experimental).every(v => !v.on), inv2.filter(v => !v.on).map(v => v.id).join());
  await api(B, '/api/settings', { discover: false });
  check('Settings shows both experimental sources, unticked',await js(`const a = document.querySelector('#expYc'), b = document.querySelector('#expWf'); return !!a && !!b && !a.checked && !b.checked;`));
  const asked = await js(`let said = ''; window.confirm = t => { said = t; return false; }; const b = document.querySelector('#expWf'); b.click(); await w(600); return (b.checked ? 'ON ' : 'off ') + said.slice(0, 80);`);
  check('switching Wellfound on asks first, quoting the terms; "Cancel" leaves it off', /^off /.test(asked) && /terms of use/.test(asked) && (await api(B, '/api/meta')).data.settings.experimental.wellfound === false, asked);
  await js(`window.confirm = () => true; document.querySelector('#expWf').click(); return 1;`); await sleep(900);
  check('"OK" switches it on, and it is saved', (await api(B, '/api/meta')).data.settings.experimental.wellfound === true && (await api(B, '/api/meta')).data.settings.experimental.ycSite === false);
  await js(`document.querySelector('#expWf').click(); return 1;`); await sleep(900);
  check('switching it off again needs no question and is saved', (await api(B, '/api/meta')).data.settings.experimental.wellfound === false && await js(`return !document.querySelector('#expWf').checked;`));
  // LinkedIn: the same switch and question; its settings card is labelled experimental and says how to switch it on
  check('the LinkedIn searches card is labelled experimental and, while LinkedIn is off, says where to switch it on', await js(`const f = document.querySelector('#liForm'); return /experimental/i.test(f.querySelector('.card-h').textContent) && !document.querySelector('#liOff').hidden && /Experimental sources/.test(document.querySelector('#liOff').textContent);`));
  const liAsked = await js(`let said = ''; window.confirm = t => { said = t; return false; }; const b = document.querySelector('#expLi'); b.click(); await w(600); return (b.checked ? 'ON ' : 'off ') + said;`);
  check('switching LinkedIn on asks first, quoting LinkedIn\'s terms; "Cancel" leaves it off', /^off /.test(liAsked) && /User Agreement/.test(liAsked) && /bots or other unauthorized automated methods/.test(liAsked) && (await api(B, '/api/meta')).data.settings.experimental.linkedin === false, liAsked.slice(0, 160));
  await js(`window.confirm = () => true; document.querySelector('#expLi').click(); return 1;`); await sleep(900);
  { const m = (await api(B, '/api/meta')).data;
    check('"OK" switches LinkedIn on: saved, its Sources row is on, and the card no longer says it is off', m.settings.experimental.linkedin === true && m.sources.find(s => s.id === 'linkedin')?.off === false && await js(`return document.querySelector('#liOff').hidden;`)); }
  await js(`document.querySelector('#expLi').click(); return 1;`); await sleep(900);
  check('switching LinkedIn off again needs no question; its Sources row is off', (await api(B, '/api/meta')).data.settings.experimental.linkedin === false && (await api(B, '/api/meta')).data.sources.find(s => s.id === 'linkedin')?.off === true);
  // the careers sites whose terms forbid automated reading: the same switch and question, each quoting its own terms
  for (const [key, name, terms] of [['amazon-careers', 'Amazon', /data mining, robots, or similar data gathering and extraction tools/], ['apple-careers', 'Apple', /“page-scrape”, “robot”, “spider”/]]) {
    const SW = `document.querySelector('#srcCard [data-exp="${key}"]')`; const state = async () => { const m = (await api(B, '/api/meta')).data; return [m.settings.experimental[key], m.sources.find(s => s.id === key)?.off]; };
    const q = await js(`let said = ''; window.confirm = t => { said = t; return false; }; const b = ${SW}; b.click(); await w(600); return (b.checked ? 'ON ' : 'off ') + said;`); const no = await state();
    await js(`window.confirm = () => true; ${SW}.click(); return 1;`); await sleep(900); const yes = await state(); await js(`window.confirm = () => { throw new Error('asked'); }; ${SW}.click(); return 1;`); await sleep(900); const offAgain = await state();
    check(`switching ${name}'s careers site on asks first, quoting its terms; "Cancel" leaves it off, "OK" switches it on, and off again needs no question`, /^off /.test(q) && terms.test(q) && /could block your connection/.test(q) && no.join() === 'false,true' && yes.join() === 'true,false' && offAgain.join() === 'false,true', JSON.stringify([q.slice(0, 120), no, yes, offAgain]));
  }
  check('Roles to keep reads Computer science',await js(`return document.querySelector('#scopeSeg .on')?.dataset.v === 'computing';`));
  await js(`document.querySelector('#scopeSeg [data-v=all]').click(); return 1;`); await sleep(2000);
  check('switching to every field is saved', (await api(B, '/api/meta')).data.settings.scope === 'all');
  await js(`document.querySelector('#scopeSeg [data-v=computing]').click(); return 1;`); await sleep(2500);
  check('and back to computer science', (await api(B, '/api/meta')).data.settings.scope === 'computing');
  // signals (with the search and filters from above cleared)
  await js(`location.hash = '#jobs'; await w(600); const q = document.querySelector('#q'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); await w(400); document.querySelector('#chips #clearAll')?.click(); return 1;`); await sleep(800);
  await js(`location.hash = '#signals'; return 1;`); await sleep(2500);
  check('Signals shows niches', await js(`return document.querySelectorAll('#niches .niche').length >= 5;`));
  check('Signals flags a company that raised and has not posted, with its reasons', await waitFor(`/Fennel Harbor/.test(document.querySelector('#pred')?.textContent || '')`, 8000) && await js(`const c = [...document.querySelectorAll('#pred .pred-card')].find(x => /Fennel Harbor/.test(x.textContent)); return !!c && /Raised a Seed round of \\$3M 9 days ago/.test(c.textContent) && c.querySelectorAll('li').length >= 2;`), await js(`return (document.querySelector('#pred .pred-card')?.textContent || 'no card').replace(/\\s+/g, ' ').slice(0, 150);`));
  check('...and says plainly that it has no odds or hit rate yet', await js(`const t = document.querySelector('#pred .pred-note')?.textContent || ''; return /No odds yet/.test(t) && /none settled yet|right, \\d+ wrong so far/.test(t) && /never guesses what a posting will ask for/.test(t);`), await js(`return (document.querySelector('#pred .pred-note')?.textContent || '').slice(0, 160);`));
  check('...each card links to the company’s site, the article the money was reported in, and a web search', await js(`const c = [...document.querySelectorAll('#pred .pred-card')].find(x => /Fennel Harbor/.test(x.textContent)); const a = [...c.querySelectorAll('a')]; return a.some(x => x.href.startsWith('https://fennelharbor.example') && /Fennel Harbor/.test(x.textContent)) && a.some(x => x.href === 'https://news.example/fennelharbor-raises' && /Example News/.test(x.textContent)) && a.some(x => /Search the web/.test(x.textContent) && /google\\.com\\/search\\?q=/.test(x.href) && /Fennel/.test(decodeURIComponent(x.href))) && a.every(x => x.target === '_blank' && /noreferrer/.test(x.rel));`), await js(`return [...document.querySelectorAll('#pred .pred-card')].find(x => /Fennel Harbor/.test(x.textContent))?.querySelector('.pred-links')?.textContent.replace(/\\s+/g, ' ').slice(0, 140);`));
  const predAll = await js(`const total = (await (await fetch('/api/predictions')).json()).candidates.length; document.querySelector('#predAll')?.click(); await w(300); return { total, cards: document.querySelectorAll('#pred .pred-card').length, count: document.querySelector('#predCount').textContent, more: !!document.querySelector('#predMore') };`);
  check('every funded company with no role yet can be shown, not a fixed few', predAll.total >= 1 && predAll.cards === predAll.total && !predAll.more && /Showing \d+ of \d+/.test(predAll.count), JSON.stringify(predAll));
  check('the list can be searched and filtered by level', await js(`const q = document.querySelector('#predQ'); q.value = 'fennel'; q.dispatchEvent(new Event('input', { bubbles: true })); await w(200); const one = document.querySelectorAll('#pred .pred-card').length; q.value = 'zzzz-no-such'; q.dispatchEvent(new Event('input', { bubbles: true })); await w(200); const none = document.querySelectorAll('#pred .pred-card').length; q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); await w(200); const segs = document.querySelectorAll('#predSeg button').length; return one === 1 && none === 0 && segs === 4 && document.activeElement !== null;`));
  check('the companies table says how many it shows, and company names open their sites', await js(`return /Showing \\d+ of \\d+/.test(document.querySelector('#sigCount').textContent) && !!document.querySelector('#sigTable tbody .co b a[href^="https://"][target="_blank"]');`), await js(`return document.querySelector('#sigCount').textContent;`));
  check('Signals lists the funded companies',await js(`return document.querySelectorAll('#sigTable tbody tr').length >= 4;`), await js(`return document.querySelectorAll('#sigTable tbody tr').length + ' rows';`));
  const nq = await js(`const b = document.querySelector('#niches .niche'); const ph = b.dataset.q; b.click(); await w(1500); return ph + ' | ' + location.hash + ' | ' + document.querySelector('#viewCount').textContent;`);
  check('clicking a niche shows its roles', /#jobs/.test(nq) && !/\| 0 roles/.test(nq), nq);
  // filters
  await js(`document.querySelector('#chips #clearAll')?.click(); await w(500); document.querySelector('#openFilters').click(); await w(500); const d = document.querySelector('details[data-sec="kw"]'); if (d && !d.open) d.querySelector('summary').click(); await w(500); return 1;`);
  check('Filters offer showing doubtful listings', await js(`return !!document.querySelector('[data-bool="showDoubtful"]');`));
  await js(`document.querySelector('#sheetDone')?.click(); return 1;`);
  // logos: here every outside request is refused, so each one must fall back to the company's initial
  await js(`location.hash = '#jobs'; return 1;`); await sleep(1500);
  check('logos that cannot load fall back to the company initial', await waitFor(`document.querySelectorAll('#list .row .logo').length > 5 && !document.querySelector('#list .row .logo img')`, 10000),
    await js(`return [...document.querySelectorAll('#list .row .logo')].slice(0, 5).map(l => l.innerHTML.slice(0, 30)).join(' | ');`));
  // hostile values in a listing: nothing may run. Its row is brought into view so its logo is really asked for.
  await js(`const q = document.querySelector('#q'); q.value = 'hostile'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
  const shown = await waitFor(`document.querySelector('#list .row[data-id="${ids.hostile}"]')`, 8000);
  const tried = shown && await waitFor(`!document.querySelector('#list .row[data-id="${ids.hostile}"] .logo img')`, 8000);
  check('the hostile role is listed and its logo was tried (and fell back)', shown && tried, await js(`return (document.querySelector('#list .row[data-id="${ids.hostile}"] .logo')?.outerHTML || 'not listed').slice(0, 120);`));
  check('...without running anything', await js(`return window.__pwned === undefined;`), String(await js(`return window.__pwned;`)));
  await js(`const q = document.querySelector('#q'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;`); await sleep(500);
  await js(`location.hash = '#job:${ids.hostile}'; return 1;`);
  await waitFor(`document.querySelector('#detail .d-head')`, 15000); await sleep(1500);
  const links = await js(`return [...document.querySelectorAll('#detail a[href]')].map(a => a.getAttribute('href'));`);
  check('a hostile role opens', Array.isArray(links) && links.length > 0, Array.isArray(links) ? `${links.length} links` : links);
  check('no link in a role can run code', Array.isArray(links) && !links.some(h => /^\s*javascript:/i.test(h)), (links || []).filter(h => /javascript:/i.test(h)).join(' '));
  check('the hostile Apply link is blocked', await js(`return document.querySelector('#dApply')?.getAttribute('href');`) === '#blocked-link');
  const at = await js(`return location.href;`);
  await js(`document.querySelector('#dApply')?.click(); return 1;`); await sleep(600);
  check('clicking it opens nothing and says why', await js(`return location.href;`) === at && /not a web address/.test(await js(`return document.querySelector('#toasts').textContent;`)) && !/Did you apply/.test(await js(`return document.querySelector('#toasts').textContent;`)));
  check('...and nothing ran', await js(`return window.__pwned === undefined;`), String(await js(`return window.__pwned;`)));

  // the quick filters' text sits in the middle of each chip: the visual middle of the text (half its cap height above
  // its baseline) against the middle of the chip inside its border, for the label and the count
  await js(`location.hash = '#jobs'; return 1;`); await sleep(1200);
  const qsOff = await js(`const c = document.createElement('canvas').getContext('2d'); const out = [];
    for (const el of document.querySelectorAll('#quick .qs')) { const cs = getComputedStyle(el), r = el.getBoundingClientRect(); const mid = (r.top + parseFloat(cs.borderTopWidth) + r.bottom - parseFloat(cs.borderBottomWidth)) / 2;
      for (const p of el.querySelectorAll('span, b')) { const ps = getComputedStyle(p); const rg = document.createRange(); rg.selectNodeContents(p); const rr = rg.getClientRects()[0]; if (!rr) continue;
        c.font = ps.fontStyle + ' ' + ps.fontWeight + ' ' + ps.fontSize + ' ' + ps.fontFamily; const m = c.measureText(p.textContent.trim()); const cap = c.measureText('H').actualBoundingBoxAscent;
        out.push(+((rr.bottom - m.fontBoundingBoxDescent - cap / 2) - mid).toFixed(2)); } }
    return out;`);
  check('the quick filters’ label and count are centred in their chip within half a pixel', Array.isArray(qsOff) && qsOff.length >= 10 && qsOff.every(d => Math.abs(d) <= 0.5), JSON.stringify(qsOff));

  // For you: the Jobs screen's list and detail, fed by How roles are chosen; "Everything" holds more than a page
  await js(`localStorage.setItem('lk2.fyPer', '10'); location.reload(); return 1;`); await sleep(1500);
  await js(`location.hash = '#foryou'; return 1;`);
  // (build step 14: For you now ends with the followed companies' section, whose fits repeat by RULES.md D16;
  // these checks count the main sections' rows)
  const fyA = await waitFor(`document.querySelector('#v-jobs.fy #list .row .r-tag .tag')`, 15000) && await js(`const d = await (await fetch('/api/fit/foryou?per=1')).json(); return { total: d.total, rows: [...document.querySelectorAll('#list .row')].filter(r => !r.closest('.fy-followed')).length + [...document.querySelectorAll('#list .co-more')].filter(r => !r.closest('.fy-followed')).reduce((a, l) => a + (+l.dataset.n || 0), 0), line: document.querySelector('#fyLine').textContent, jobs: !!document.querySelector('#fyLine a[href="#jobs"]'), title: document.querySelector('#viewTitle').textContent, hidden: ['.search', '#openFilters', '#quick'].every(s => getComputedStyle(document.querySelector('#v-jobs ' + s)).display === 'none'), more: document.querySelector('#fyMore')?.textContent, all: document.querySelector('#fyAll')?.textContent, on: document.querySelector('.nav a.on')?.dataset.view };`);
  check('For you lists fits and close calls in the Jobs screen’s own layout, each tagged with its outcome, with a line saying how many fit and how many are close calls, and a link to Jobs', fyA && fyA.title === 'For you' && fyA.on === 'foryou' && fyA.total > 10 && fyA.rows === 10 && /roles? fits? your profile and \d+ (?:is a close call|are close calls)/.test(fyA.line) && /Close calls are roles Lookout’s rules cannot settle/.test(fyA.line) && fyA.jobs && fyA.hidden && !/picked|Not judged|Suggested/.test(fyA.line), JSON.stringify(fyA));
  check('...with no silent cap: Show more and Show all, each saying how many', fyA && fyA.more === `Show ${Math.min(10, fyA.total - 10)} more` && fyA.all === `Show all ${fyA.total}`, JSON.stringify([fyA?.more, fyA?.all]));
  const fyBan = await js(`return { banner: document.querySelector('#list .ai-note')?.textContent || '', secs: [...document.querySelectorAll('#list .grp span')].map(x => x.textContent), tags: [...document.querySelectorAll('#list .row .r-tag .tag')].map(x => x.textContent) };`);
  check('For you, with no country on the profile: one banner says to add it and how many roles it could not check (R-4.5-21), never a line on every role', /^Add the country you live in: [\d,]+ roles? could not be checked\./.test(fyBan.banner) && fyBan.tags.every(t => ['Fits', 'Close call', 'Not settled', 'A company you follow'].includes(t)), JSON.stringify(fyBan).slice(0, 300));
  check('...and its sections are headed in the agreed order', fyBan.secs.length >= 1 && fyBan.secs[0] === 'Fit your profile, posted in the last 14 days', JSON.stringify(fyBan.secs));
  // (the whole list, so a company's newest roles are in it whatever the first page holds)
  // (fixture changed 2026-12-13: most made-up roles ask 2+ or 3+ years, which the default of 0 years above now sets aside,
  // leaving no company with folded new roles; the person sets 2 years above for the fold checks, then it is reset)
  await api(B, '/api/fit', { set: { yearsAbove: 2 } }); await js(`location.reload(); return 1;`); await sleep(2500); await waitFor(`document.querySelector('#v-jobs.fy #list .row .r-tag .tag')`, 15000);
  const fyG = await js(`let l = [...document.querySelectorAll('#list .co-more')].find(x => / new$/.test(x.textContent)); let all = false; if (!l) { [...document.querySelectorAll('#list button')].find(b => /^Show all \\d+/.test(b.textContent))?.click(); all = true; await w(900); l = [...document.querySelectorAll('#list .co-more')].find(x => / new$/.test(x.textContent)); } if (!l) return { none: true };
    const key = l.dataset.co, said = +l.textContent.match(/, (\\d+) new$/)[1], n = +l.dataset.n, co = l.previousElementSibling.querySelector('.r-co').textContent;
    l.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); await w(400);
    const rows = [...document.querySelectorAll('#list .row')].filter(r => r.querySelector('.r-co').textContent === co);
    const out = { co, said, n, rows: rows.length, hot: rows.slice(1).filter(r => r.classList.contains('hot')).length, text: l.textContent };
    [...document.querySelectorAll('#list .co-more')].find(x => x.dataset.co === key)?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); await w(300); return out;`);
  check('For you folds a company’s roles the same way, and "N more roles at X, K new" counts the folded roles the rows mark as new', !fyG.none && fyG.n >= 2 && fyG.rows === fyG.n + 1 && fyG.said > 0 && fyG.said === fyG.hot, JSON.stringify(fyG));
  if (!fyG.none) {
    await js(`const l = [...document.querySelectorAll('#list .co-more')].find(x => x.previousElementSibling?.querySelector('.r-co')?.textContent === ${JSON.stringify(fyG.co)}); l.previousElementSibling.click(); await w(900); document.activeElement?.blur(); return 1;`);
    await press('ArrowDown', 'ArrowDown', 40); await press('Enter', 'Enter', 13, '\r'); await sleep(700); await press('ArrowDown', 'ArrowDown', 40); await sleep(500);
    const fyK = await js(`const rows = [...document.querySelectorAll('#list .row')].filter(r => r.querySelector('.r-co').textContent === ${JSON.stringify(fyG.co)}); const out = { n: rows.length, sel: document.querySelector('#list .row.sel')?.dataset.id, third: rows[2]?.dataset.id }; const c = [...document.querySelectorAll('#list .co-more')].find(x => x.getAttribute('aria-expanded') === 'true'); c?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); await w(300); document.querySelector('#dClose')?.click(); await w(300); return out;`);
    check('...and from the keyboard there: Down to the line, Enter opens it, Down goes on to the next folded role', fyK.n === fyG.n + 1 && fyK.sel === fyK.third, JSON.stringify(fyK));
  }
  await api(B, '/api/fit', { reset: ['yearsAbove'] }); await js(`location.reload(); return 1;`); await sleep(2500); await waitFor(`document.querySelector('#fyMore')`, 15000);
  // (back to the first page of For you, as the window opens it, when the fold check above had to show them all)
  if (!await js(`return !!document.querySelector('#fyMore');`)) { await js(`location.reload(); return 1;`); await sleep(2500); await waitFor(`document.querySelector('#fyMore')`, 15000); }
  const fyB = await js(`document.querySelector('#fyMore').click(); await w(1500); for (let l, i = 0; (l = document.querySelector('#list .co-more[aria-expanded=false]')) && i < 500; i++) l.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); await w(300); const main = [...document.querySelectorAll('#list .row')].filter(r => !r.closest('.fy-followed')); const a = main.length; const ids = main.map(r => r.dataset.id); return { a, unique: new Set(ids).size === ids.length, left: !!document.querySelector('#fyMore'), line: document.querySelector('#fyLine').textContent };`);
  check('...Show more loads the next page, each role once', fyB.a === Math.min(fyA.total, 20) && fyB.unique, JSON.stringify(fyB));
  const fyC = await js(`const r = [...document.querySelectorAll('#list .row:not(.sel)')].find(x => /Close call/.test(x.textContent)) || document.querySelector('#list .row:not(.sel)'); r.click(); await w(2000); const m = document.querySelector('#detail .matchcard'); return { open: !!document.querySelector('#detail .d-title'), head: m?.querySelector('b')?.textContent, text: m?.textContent || '' };`);
  check('...and an open role says how it lines up: its outcome, the open fact or the reason, the skills sentence, and that it says nothing about being hired', fyC.open && ['Fits', 'Close call', 'Not settled'].includes(fyC.head) && /(?:You have \d+ of the \d+ skills it names|Names few skills|Skills not known|Add your skills)/.test(fyC.text) && /says nothing about whether you will be hired/.test(fyC.text) && !/Strong match|Good match|Partial match|%/.test(fyC.text), JSON.stringify(fyC).slice(0, 300));
  await js(`localStorage.removeItem('lk2.fyPer'); return 1;`);

  // How roles are chosen: every control saves, comes back after a reload, and belongs to the open profile
  const CH_READ = `const card = document.querySelector('#chooseCard'); const on = s => card.querySelector(s + ' button.on')?.dataset.v || ''; const chips = k => [...card.querySelectorAll('[data-chips="' + k + '"] .chip .v')].map(x => x.textContent).join('|');
    const read = () => ({ yearsHave: card.yearsHave.value, yearsAbove: card.yearsAbove.value, aiBudget: card.aiBudget.value, remote: card.alwaysRemote.checked, abroad: card.showAbroad.checked, interns: card.internsAnyway.checked, unpaid: card.hideUnpaid.checked, hide: chips('hideTitles'), kinds: chips('roleKinds'), notForMe: chips('avoidKinds'), gone: ['#chChooser', '#chShow', '#chSenior', '#chIntern', '#chAlertFor', '#chModes', '[data-chips=mustHaves]', '[data-chips=dealBreakers]', '[name=matchFloor]'].filter(s => card.querySelector(s)).join() });`;
  const chOpen = async () => { await js(`location.hash = '#settings'; return 1;`); return waitFor(`/^For /.test(document.querySelector('#chWho')?.textContent || '') && document.querySelector('#chooseCard [data-chips="hideTitles"]')?.textContent`, 15000); };
  await chOpen();
  const chBefore = await js(`${CH_READ} return read();`);
  check('How roles are chosen starts at the approved defaults, and the removed controls are gone (0 years above since 2026-12-13)', chBefore.yearsAbove === '0' && chBefore.remote === true && chBefore.abroad === false && chBefore.interns === false && chBefore.unpaid === false && chBefore.hide === '' && chBefore.gone === '', JSON.stringify(chBefore));
  const set = await js(`${CH_READ}
    const click = async s => { card.querySelector(s).click(); await w(700); };
    const num = async (n, v) => { card[n].value = v; card[n].dispatchEvent(new Event('change', { bubbles: true })); await w(800); };
    const add = async (k, v) => { const i = card.querySelector('[data-add="' + k + '"]'); i.value = v; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await w(800); };
    await num('yearsHave', '1.5'); await num('yearsAbove', '3'); await num('aiBudget', '150');
    await add('hideTitles', 'Director'); await add('hideTitles', 'Architect'); await click('[data-rmchip="hideTitles"][data-idx="0"]');
    // (build step 14: the profile now starts with kinds read by rules, so the kind removed is found by its name)
    await add('roleKinds', 'backend'); await add('roleKinds', 'Frontend'); [...card.querySelectorAll('[data-chips="roleKinds"] .chip')].find(c => c.querySelector('.v').textContent === 'Frontend').querySelector('[data-rmchip]').click(); await w(800);
    for (const k of ['alwaysRemote', 'showAbroad', 'internsAnyway', 'hideUnpaid']) { card[k].click(); await w(800); }
    return { now: read(), msg: document.querySelector('#chMsg').textContent };`);
  const kindsWant = [...chBefore.kinds.split('|').filter(k => k && !['Backend', 'Frontend'].includes(k)), 'Backend'].join('|');
  const want = { yearsHave: '1.5', yearsAbove: '3', aiBudget: '150', remote: false, abroad: true, interns: true, unpaid: true, hide: 'Architect', kinds: kindsWant, notForMe: 'Frontend', gone: '' };
  const same = (a, b) => Object.keys(want).filter(k => String(a?.[k]) !== String(b[k]));
  check('every control of How roles are chosen changes and says it is saved', same(set.now, want).length === 0 && /Saved/.test(set.msg), `differs: ${same(set.now, want).join(', ')} ${JSON.stringify(set.now)}`);
  const saved = (await api(B, '/api/fit')).data;
  check('...and what is saved is what the rules use (removing a kind moved it to Not for me, R-4.6-07)', saved.budget === 150 && saved.fit.yearsHave === 1.5 && saved.fit.yearsAbove === 3 && saved.fit.alwaysRemote === false && saved.fit.showAbroad === true && saved.fit.internsAnyway === true && saved.fit.hideUnpaid === true && saved.fit.roleKinds.join('|') === kindsWant && saved.fit.avoidKinds.join() === 'Frontend' && saved.person.removedKinds.join() === 'Frontend' && saved.person.yearsAbove === 3 && saved.fit.source.yearsAbove === 'you', JSON.stringify(saved.person));
  await js(`location.reload(); return 1;`); await sleep(1500); await chOpen();
  const reloaded = await js(`${CH_READ} return read();`);
  check('...and every one comes back after a reload', same(reloaded, want).length === 0, `differs: ${same(reloaded, want).join(', ')}`);
  const other = await api(B, '/api/profiles', { action: 'create', label: 'Other Person' }); const otherId = other.data.profiles?.find(x => x.active)?.id;
  await js(`location.reload(); return 1;`); await sleep(1500); await chOpen();
  const fresh = await js(`${CH_READ} return read();`);
  check('...per profile: another profile has its own (the defaults), and the daily AI limit is the computer’s, shared', fresh.yearsAbove === '0' && fresh.remote === true && fresh.abroad === false && fresh.hide === '' && fresh.kinds === '' && fresh.aiBudget === '150', JSON.stringify(fresh));
  await js(`location.hash = '#foryou'; return 1;`); await sleep(2500);
  check('For you with no résumé or skills still lists roles (statement 14), each saying to add skills, with the banner to add the country', await waitFor(`document.querySelector('#list .row') && document.querySelector('#list .ai-note [data-to="profileForm"]')`, 8000) && await js(`document.querySelector('#list .row').click(); await w(1200); return /Add your skills to see how they line up/.test(document.querySelector('#detail .matchcard')?.textContent || '');`), await js(`return (document.querySelector('#list')?.textContent || '').slice(0, 160);`));
  await api(B, '/api/profiles', { action: 'switch', id: 'p1' }); await api(B, '/api/profiles', { action: 'delete', id: otherId });
  await js(`location.reload(); return 1;`); await sleep(1500); await chOpen();
  const back1 = await js(`${CH_READ} return read();`);
  check('...and switching back brings the first profile’s choices back', same(back1, want).length === 0, `differs: ${same(back1, want).join(', ')}`);
  // build step 14: kinds read by rules show their evidence in words on focus (R-4.4-07); "Only my kinds" (R-4.6-07)
  { await br.send('Emulation.setFocusEmulationEnabled', { enabled: true }); // a headless window has no focus of its own
    const kw = await js(`const card = document.querySelector('#chooseCard'); const c = [...card.querySelectorAll('[data-chips="roleKinds"] .chip[data-why]')][0];
      if (!c) return { none: true }; c.focus(); await w(200); return { kind: c.querySelector('.v').textContent, why: document.querySelector('#kindWhy').textContent, tab: c.tabIndex, only: card.onlyMine.checked };`);
    check('a kind of work read by rules says why, in words, when it is focused (no floating box)', !kw.none && kw.tab === 0 && kw.why.startsWith(`${kw.kind}: `) && kw.why.length > kw.kind.length + 6 && kw.only === false, JSON.stringify(kw));
    await js(`document.querySelector('#chooseCard').onlyMine.click(); await w(900); return 1;`);
    const om = (await api(B, '/api/fit')).data;
    check('"Only my kinds" is off by default, and the switch saves it and the rules read it', om.fit.onlyMine === true && om.fit.source.onlyMine === 'you' && om.person.onlyMine === true, JSON.stringify([om.fit.onlyMine, om.person.onlyMine]));
    await api(B, '/api/fit', { set: { onlyMine: false } }); }
  // R-4.6-17, D16: "From companies you follow", after the main sections: fits first, then their other roles, a choice inside it
  { await api(B, '/api/fit', { set: { followRoles: 'all' } });
    const fyAll = (await api(B, '/api/fit/foryou?per=50')).data; const fl = fyAll.follow;
    const order = fl?.jobs.map(j => (j.out.o === 'fit' ? 0 : 1)) || [];
    check('For you has a last section for followed companies: their fits first, then their other roles, never a role that is not open', fl && fl.total === fl.jobs.length && fl.jobs.length > 0 && fl.jobs.every(j => j.company === 'Kestrel Systems' && j.out.o !== 'closed' && j.followed) && order.every((v, i) => i === 0 || v >= order[i - 1]) && fl.fits === order.filter(v => v === 0).length && fl.show === 'all', JSON.stringify(fl && { show: fl.show, fits: fl.fits, total: fl.total, o: fl.jobs.map(j => j.out.o) }));
    check('...a role there that is set aside carries its reason', (fl?.jobs || []).filter(j => j.out.o === 'aside').every(j => j.out.why));
    await js(`location.hash = '#foryou'; return 1;`); await waitFor(`document.querySelector('#list .grp[data-g="s4"]')`, 15000);
    const sec = await js(`const g = document.querySelector('#list .grp[data-g="s4"]'); const after = [...document.querySelectorAll('#list .grp')].pop() === g; const seg = document.querySelector('#fySeg button.on')?.dataset.v; document.querySelector('#fySeg button[data-v="fits"]').click(); await w(2500);
      return { label: g.textContent, last: after, seg, now: document.querySelector('#fySeg button.on')?.dataset.v };`);
    const fyFits = (await api(B, '/api/fit/foryou?per=50')).data.follow;
    check('...it comes after the main sections, with a choice inside it, all roles or fits only, that is saved', /From companies you follow/.test(sec.label) && sec.last && sec.seg === 'all' && sec.now === 'fits' && fyFits.show === 'fits' && fyFits.jobs.every(j => j.out.o === 'fit'), JSON.stringify([sec, fyFits.total]));
    await api(B, '/api/fit', { set: { followRoles: 'all' } }); }

  // For you and Jobs share one list: Jobs is itself again whichever screen was opened in between
  { const hop = await js(`const see = () => JSON.stringify([document.querySelector('#viewTitle').textContent, document.querySelector('#viewCount').textContent, [...document.querySelectorAll('#list .row')].slice(0, 5).map(r => r.dataset.id), document.querySelectorAll('#list .r-tag .tag').length]);
      const walk = async (...to) => { for (const h of to) { location.hash = h; await w(h === '#foryou' ? 1500 : 700); } return see(); };
      const straight = await walk('#foryou', '#jobs'), fy = await walk('#foryou'), signals = await walk('#signals', '#jobs'), settings = await walk('#foryou', '#settings', '#jobs');
      const like = (await (await fetch('/api/jobs')).json()).jobs.find(j => j.id === document.querySelector('#list .row').dataset.id), made = { ...like, id: 'made-c', title: 'Made Engineer', company: 'Made while away' };
      const say = x => window.__feed.dispatchEvent(new MessageEvent('jobs', { data: JSON.stringify(x) })), has = () => !!document.querySelector('#list .row[data-id="made-c"]');
      location.hash = '#settings'; await w(700); say({ added: [made], quiet: true }); await w(5600); location.hash = '#jobs'; await w(700); const came = has();
      say({ added: [], removed: ['made-c'] }); await w(300); return { straight, fy, signals, settings, came, left: has() };`);
    check('Jobs opened from For you by way of another screen shows Jobs, not For you’s list and title', hop.fy !== hop.straight && hop.signals === hop.straight && hop.settings === hop.straight, JSON.stringify([hop.straight, hop.signals, hop.settings]).slice(0, 260));
    check('...and roles that came in while another screen was open are there', hop.came && !hop.left, JSON.stringify([hop.came, hop.left])); }

  // Your keywords, your rules, Lookout's rules and What your agent changed (RULES.md 4.9): in the window, at once
  { await api(B, '/api/fit', { reset: ['yearsHave', 'yearsAbove', 'hideTitles', 'alwaysRemote', 'showAbroad', 'internsAnyway', 'hideUnpaid', 'roleKinds', 'avoidKinds'] });
    await js(`location.hash = '#settings'; return 1;`); await waitFor(`document.querySelector('#baseRows [data-baseon]') && document.querySelector('#kwAlsoN')?.textContent`, 15000);
    const kw = await js(`const i = document.querySelector('#kwAlsoIn'); i.value = 'Platform'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await w(1500);
      return { chips: [...document.querySelectorAll('#kwAlso .chip .v')].map(x => x.textContent).join('|'), n: document.querySelector('#kwAlsoN').textContent, msg: document.querySelector('#kwMsg').textContent };`);
    check('keywords: a word added in Settings is saved at once and shown as a chip, with the count', kw.chips === 'Platform' && /1 keyword/.test(kw.n) && /added Platform/.test(kw.msg) && (await api(B, '/api/yours')).data.also.join() === 'Platform', JSON.stringify(kw));
    const kwTry = await js(`const i = document.querySelector('#kwNeverIn'); i.value = 'remote'; document.querySelector('[data-kwtry="never"]').click(); await w(2500); return document.querySelector('#kwTry').textContent;`);
    check('keywords: Try it says over how many stored roles, how many it matches and changes, before adding', /Over \d+ stored roles: matches \d+; changes \d+/.test(kwTry) && !(await api(B, '/api/yours')).data.never.length, kwTry.slice(0, 200));
    await js(`location.hash = '#jobs'; return 1;`); await sleep(1500);
    const kwRow = await js(`return [...document.querySelectorAll('#list .row')].map(r => r.textContent).find(t => /Shown because it matches your keyword: Platform\\./.test(t)) || '';`);
    check('keywords: a role with the word says why in Jobs, in words', /Platform/.test(kwRow), kwRow.slice(0, 200));
    await js(`location.hash = '#settings'; return 1;`); await waitFor(`document.querySelector('#kwAlso .chip')`, 8000);
    await js(`document.querySelector('[data-kwrm="also"][data-idx="0"]').click(); await w(1200); return 1;`);
    check('keywords: the cross removes a word', !(await api(B, '/api/yours')).data.also.length);
    // a rule made and tried in the window
    const ru = await js(`document.querySelector('#ruleNew').click(); await w(300); const box = document.querySelector('#ruleEdit');
      const set = async (sel, v, ev = 'change') => { const el = box.querySelector(sel); el.value = v; el.dispatchEvent(new Event(ev, { bubbles: true })); await w(250); };
      await set('[data-e="name"]', 'No remote roles', 'input'); await set('[data-e="if.0.fact"]', 'workMode'); await set('[data-e="if.0.op"]', 'is'); await set('[data-e="if.0.value"]', 'Remote', 'input'); await set('[data-e="then.0.do"]', 'aside');
      box.querySelector('[data-re="try"]').click(); await w(2500); const tried = box.querySelector('#ruleTry').textContent;
      box.querySelector('[data-re="json"]').click(); await w(300); const json = box.querySelector('[data-json]')?.value || '';
      box.querySelector('[data-re="json"]').click(); await w(300);
      box.querySelector('[data-re="save"]').click(); await w(2000);
      return { tried, json, list: document.querySelector('#ruleList').textContent, msg: document.querySelector('#ruleMsg').textContent, open: !document.querySelector('#ruleEdit').hidden };`);
    const saved1 = (await api(B, '/api/yours')).data.rules;
    check('rules: made with the form, tried (over every stored role, with examples each way), seen as JSON, and saved at once', /Over \d+ stored roles: matches [1-9]\d*; changes [1-9]/.test(ru.tried) && /Now set aside/.test(ru.tried) && /"fact": "workMode"/.test(ru.json) && saved1.length === 1 && saved1[0].name === 'No remote roles' && /If work mode is Remote, then set aside\./.test(ru.list) && !ru.open, JSON.stringify(ru).slice(0, 400));
    await js(`location.hash = '#jobs'; return 1;`); await sleep(1500);
    const tagged = await js(`return [...document.querySelectorAll('#list .row .r-tag')].map(r => r.textContent).find(t => /Set aside by your rule ‘No remote roles’\\./.test(t)) || '';`);
    check('rules: a role the rule set aside says so on its row', /Set aside/.test(tagged), tagged);
    const win = await js(`const row = [...document.querySelectorAll('#list .row')].find(r => /Set aside by your rule/.test(r.textContent)); row.click(); await w(1800); return document.querySelector('#detail .matchcard')?.textContent || '';`);
    check('rules: the role window gives the rule\'s reason and what Lookout\'s own rules said', /Set aside by your rule ‘No remote roles’\./.test(win) && /Lookout's own rules said:/.test(win), win.slice(0, 300));
    await js(`location.hash = '#settings'; return 1;`); await waitFor(`document.querySelector('#ruleList [data-ract="on"]')`, 8000);
    // Try it on a SAVED rule (its row's link, not the editor's button) shows its counts in the row's own box
    const savedTry = await js(`const row = document.querySelector('#ruleList [data-rule]'); row.querySelector('[data-ract="try"]').click(); await w(2500); return row.querySelector('[data-rtry]')?.textContent || '';`);
    // (the rule is saved and on, so trying it as it is changes nothing: the counts say how many roles it matches)
    check('rules: Try it on a saved rule shows its counts under that rule: over how many stored roles, how many it matches, how many it changes', /Over \d+ stored roles: matches [1-9]\d*; changes \d+/.test(savedTry), savedTry.slice(0, 200));
    await js(`document.querySelector('#ruleList [data-ract="on"]').click(); await w(1200); return 1;`);
    check('rules: the switch turns a rule off', (await api(B, '/api/yours')).data.rules[0].on === false);
    // Lookout's rules: a switch and a number
    const bs = await js(`document.querySelector('[data-baseon="years"]').click(); await w(1200); const n = document.querySelector('[data-num="closeDays"]'); n.value = '9'; n.dispatchEvent(new Event('change', { bubbles: true })); await w(1200);
      return { msg: document.querySelector('#baseMsg').textContent, since: document.querySelector('[data-base="years"]').textContent, fixed: [...document.querySelectorAll('#baseRows .tag')].map(t => t.textContent).join() };`);
    const ys = (await api(B, '/api/yours')).data;
    check('Lookout\'s rules: a switch and a number take effect at once and are saved; the two fixed limits say Always', ys.base.find(r => r.id === 'years').on === false && ys.numbers.closeDays === 9 && /Off since/.test(bs.since) && bs.fixed === 'Always,Always' && /Days a close call stays in For you: 14 to 9/.test(bs.msg) && (await api(B, '/api/meta')).data.person.off.includes('years'), JSON.stringify(bs));
    await api(B, '/api/yours', { what: 'base', id: 'years', on: true }); await api(B, '/api/yours', { what: 'number', key: 'closeDays', value: 14 }); await api(B, '/api/yours', { what: 'deleteRule', id: saved1[0].id });
    // What your agent changed: an agent's change listed, and undone in the window
    const agentPost = (p, body, key) => new Promise(ok => { const r = http.request({ host: '127.0.0.1', port: Number(new URL(B).port), method: 'POST', path: p, headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}`, 'x-lookout-client': 'claude-code' } : {}) } }, res => { let s = ''; res.on('data', c => { s += c; }); res.on('end', () => ok(JSON.parse(s || '{}'))); }); r.end(JSON.stringify(body)); });
    const akey = (await agentPost('/api/connect/key', {})).key;
    await agentPost('/api/agent/tool/change_keywords', { list: 'never', add: ['unpaid'] }, akey);
    await js(`location.hash = '#settings'; return 1;`); await waitFor(`document.querySelector('#agChList [data-undo]')`, 10000);
    const ag = await js(`const row = document.querySelector('#agChList .list-row'); const before = row.textContent; row.querySelector('[data-undo]').click(); await w(2000); return { before, after: document.querySelector('#agChList .list-row')?.textContent || '', n: document.querySelector('#agChN').textContent };`);
    check('What your agent changed: the agent\'s change is listed with its name, before and after, and Undo puts it back', /Never show: added unpaid/.test(ag.before) && /By Claude Code/.test(ag.before) && /Undone/.test(ag.after) && /1 change/.test(ag.n) && !(await api(B, '/api/yours')).data.never.length, JSON.stringify(ag).slice(0, 300));
  }

  // What this set aside this week: each count is the list it opens (same number, counted the same way), rules that set
  // nothing aside share one closing line, and Back (the link, and the browser's) returns to Settings where it was
  await waitFor(`document.querySelector('#chAside a[href^="#aside:"]')`, 15000);
  await openGroup('you'); // its group, You, open (a card in a group that is not open is not drawn)
  const sa0 = await js(`const box = document.querySelector('#chAside'); const sc = document.querySelector('#setScroll'); box.scrollIntoView({ block: 'center' }); await w(300);
    const rows = [...box.querySelectorAll('.set-rule')].map(r => ({ label: r.querySelector('span').textContent, n: r.querySelector('a')?.textContent || '', href: r.querySelector('a')?.getAttribute('href') || '' }));
    return { rows, text: box.textContent, top: sc.scrollTop };`);
  const sa1 = sa0.rows[0]; const saKey = sa1?.href.slice(7); const saList = saKey ? (await api(B, `/api/fit/foryou?rule=${encodeURIComponent(saKey)}&per=1`)).data : null;
  check('Set aside this week: only rules that set something aside have a row, each count a link; the rest are named in one closing line, with no "0 roles" rows', sa0.rows.length >= 1 && sa0.rows.every(r => /^\d[\d,]* roles?$/.test(r.n) && /^#aside:/.test(r.href)) && !/\b0 roles\b/.test(sa0.text) && /Nothing set aside by: [a-z]/.test(sa0.text) && !/can differ/.test(sa0.text), JSON.stringify(sa0).slice(0, 500));
  check('...each count is the number the list it opens holds, counted the same way', saList && `${saList.total} role${saList.total === 1 ? '' : 's'}` === sa1.n, JSON.stringify([sa1, saList?.total]));
  await js(`document.querySelector('#chAside a[href^="#aside:"]').click(); return 1;`);
  const sa2 = await waitFor(`location.hash.startsWith('#aside:') && document.querySelector('#viewTitle').textContent === 'Set aside' && document.querySelector('#fyBack')`, 15000) && await js(`return { hash: location.hash, count: document.querySelector('#viewCount').textContent, back: document.querySelector('#fyBack').textContent, line: document.querySelector('#fyLine').textContent };`);
  check('...a count opens that list at its own address, headed with the same number, and its Back link names Settings', sa2 && sa2.hash === sa1.href && sa2.count === String(saList?.total) && sa2.back === 'Back to Settings' && !/can differ|For you/.test(sa2.line), JSON.stringify(sa2));
  await js(`document.querySelector('#fyBack').click(); return 1;`);
  const sa3 = await waitFor(`location.hash === '#settings' && !document.querySelector('#v-settings').classList.contains('hidden')`, 10000) && await js(`await w(500); return document.querySelector('#setScroll').scrollTop;`);
  check('...Back to Settings returns to Settings at the same place, How roles are chosen in view', sa3 !== false && Math.abs(sa3 - sa0.top) <= 2, JSON.stringify([sa0.top, sa3]));
  await js(`document.querySelector('#chAside a[href^="#aside:"]').click(); return 1;`); await waitFor(`location.hash.startsWith('#aside:') && document.querySelector('#fyBack')`, 15000);
  await js(`history.back(); return 1;`);
  const sa4 = await waitFor(`location.hash === '#settings' && !document.querySelector('#v-settings').classList.contains('hidden')`, 10000) && await js(`await w(500); return document.querySelector('#setScroll').scrollTop;`);
  check('...and so does the browser’s Back', sa4 !== false && Math.abs(sa4 - sa0.top) <= 2, JSON.stringify([sa0.top, sa4]));
  // a jump from the guide to another card is a step of its own: Back returns to the guide
  const gj = await js(`document.querySelector('#setGuide').click(); await w(300); const g = document.querySelector('#guideCard'); g.querySelectorAll('details').forEach(d => d.open = true); const b = g.querySelector('[data-to="pushForm"]'); b.scrollIntoView({ block: 'center' }); await w(300); const sc = document.querySelector('#setScroll'); const before = sc.scrollTop; b.click(); await w(600); const moved = sc.scrollTop; history.back(); await w(700); return { before, moved, after: sc.scrollTop, hash: location.hash };`);
  check('a jump from the guide to Phone alerts, then Back, returns to the same place in the guide', gj.hash === '#settings' && Math.abs(gj.moved - gj.before) > 50 && Math.abs(gj.after - gj.before) <= 2, JSON.stringify(gj));
  // a role opened from Pipeline: Jobs offers the way back to Pipeline
  await js(`location.hash = '#pipeline'; return 1;`); await waitFor(`document.querySelector('#kanban .pcard')`, 10000);
  await js(`document.querySelector('#kanban .pcard').click(); return 1;`);
  const pj = await waitFor(`location.hash === '#jobs' && document.querySelector('#detail .d-title') && !document.querySelector('#jobsBack').classList.contains('hidden')`, 10000) && await js(`return document.querySelector('#jobsBack').textContent;`);
  check('a role opened from Pipeline opens in Jobs with "Back to Pipeline"', pj === 'Back to Pipeline', String(pj));
  await js(`document.querySelector('#jobsBack').click(); return 1;`);
  check('...which returns to Pipeline, and Jobs reached from the sidebar has no such link', await waitFor(`location.hash === '#pipeline' && !document.querySelector('#v-pipeline').classList.contains('hidden')`, 10000) && await js(`location.hash = '#jobs'; await w(500); return document.querySelector('#jobsBack').classList.contains('hidden');`));
  // put the first profile back as it was for the rest of the tests
  await api(B, '/api/settings', { aiBudget: 200 });
  await api(B, '/api/fit', { reset: ['yearsHave', 'yearsAbove', 'hideTitles', 'seniorTitles', 'internships', 'places', 'alwaysRemote', 'workModes', 'mustHaves', 'dealBreakers'] });
  await js(`location.hash = '#jobs'; return 1;`); await sleep(800);

  // ---------------------------------------------------------------- the agent connector in the window
  // An agent's work, put in through the connector's own routes (as mcp/server.mjs sends them: a program on this
  // computer, the agent key, no browser headers).
  const PORTN = Number(new URL(B).port);
  const raw = (p, body, headers = {}) => new Promise(resolve => { const s = JSON.stringify(body || {}); const req = http.request({ host: '127.0.0.1', port: PORTN, method: 'POST', path: p, headers: { host: `127.0.0.1:${PORTN}`, 'content-type': 'application/json', 'content-length': Buffer.byteLength(s), ...headers } }, res => { let t = ''; res.on('data', c => { t += c; }); res.on('end', () => { let d = t; try { d = JSON.parse(t); } catch { } resolve({ status: res.statusCode, data: d }); }); }); req.setTimeout(90000, () => req.destroy(new Error(`no answer from ${p} after 90 s`))); req.on('error', e => resolve({ status: 0, data: e.message })); req.end(s); });
  const AKEY = (await raw('/api/connect/key', {})).data.key;
  const tool = (name, a) => raw('/api/agent/tool/' + name, a, { authorization: `Bearer ${AKEY}`, 'x-lookout-client': 'claude-code' });
  await api(B, '/api/settings', { profile: { name: 'Test Person', skills: ['Python', 'SQL', 'Docker', 'TypeScript', 'React', 'Git'], yearsExp: 0, strictFit: true, experience: ['Software Engineering Intern, Quillfeather Labs (2025): built a Python service loading 2 million rows a day into PostgreSQL'] } });
  await tool('save_evaluation', { role_id: ids.rich, verdict: 'apply', summary: 'An internship that asks for no experience.', fit: ['Python and SQL, both named, are on the profile.'], pay: 'not stated', company_signs: [], red_flags: ['Pay is not stated.'], listing_real: { verdict: 'looks real', why: 'On its own careers site.' } });
  await tool('save_cv', { role_id: ids.rich, sections: [{ heading: 'Experience', lines: [{ text: 'Built a Python service that loads 2 million rows a day into PostgreSQL', from: 'experience:0' }, { text: 'Led a team of four on the payments dashboard', from: 'experience:0' }] }] });
  await tool('save_cover_letter', { role_id: ids.rich, text: 'Dear Quillfeather Labs team, I would like to apply for the Software Engineering Intern role, which asks for Python and SQL.' });
  await tool('save_answers', { role_id: ids.rich, answers: [{ question: 'Why do you want to work here?', answer: 'The tools.', source: 'experience:0' }, { question: 'What is your notice period?', answer: '', source: 'needs you' }] });
  // form_seen: the agent read the form in its own browser (Approve is offered only for a form that was read, 2026-12-13)
  const prep = await tool('prepare_application', { role_id: ids.rich, reason: 'Ask me first is on.', form_seen: true });
  check('the agent\'s work for a role and a package in Approvals can be put in through the connector', prep.status === 200 && prep.data.inApprovals, JSON.stringify(prep.data).slice(0, 160));
  await js(`location.reload(); return 1;`); await sleep(1500);
  check('Approvals is in the sidebar below Pipeline, with its count', await waitFor(`document.querySelector('#nApprovals')?.textContent === '1'`, 15000) && await js(`const a = [...document.querySelectorAll('.nav a')].map(x => x.dataset.view); return a.indexOf('approvals') === a.indexOf('pipeline') + 1;`), await js(`return document.querySelector('#nApprovals')?.textContent;`));
  await js(`location.hash = '#approvals'; return 1;`);
  const apA = await waitFor(`document.querySelector('#apprFull .appr-card')`, 15000) && await js(`const c = document.querySelector('#apprFull .appr-card'); return { title: c.querySelector('.r-title').textContent, made: [...c.querySelectorAll('.made .tag')].map(t => t.textContent), why: c.querySelector('.why').textContent, acts: [...c.querySelectorAll('.appr-acts > *')].map(b => b.textContent), href: c.querySelector('[data-approve]').getAttribute('href'), group: document.querySelector('#apprFull .sub-h')?.textContent, empty: document.querySelector('#apprEmpty').hidden, on: document.querySelector('.nav a.on')?.dataset.view };`);
  // (2026-12-13: Approve no longer opens the form itself: Lookout opens it in the browser, one at a time, and its extension
  // fills it, so in Ask me first the button says what happens: Approve and fill; src/applysend.mjs)
  check('Approvals shows the package under Waiting for you: the role, what was prepared (labelled as the agent\'s), why it is there, and Approve and fill, Review, Discard', apA && apA.title === 'Software Engineering Intern' && ['Tailored CV', 'Cover letter', '2 answers', 'Evaluation'].every(m => apA.made.includes(m)) && apA.made.some(m => /Written by your agent/.test(m)) && /Ask me first is on\./.test(apA.why) && /Claude Code/.test(apA.why) && apA.acts.join('|') === 'Approve and fill|Review|Discard' && apA.href === null && /^Waiting for you 1$/.test(apA.group || '') && apA.empty && apA.on === 'approvals', JSON.stringify(apA));
  await js(`document.querySelector('[data-discard]').click(); return 1;`); await sleep(1200);
  const apE = await js(`return { empty: !document.querySelector('#apprEmpty').hidden, h: document.querySelector('#apprEmpty h3').textContent, list: document.querySelector('#apprFull').hidden, decided: document.querySelector('#apprDecided summary').textContent };`);
  check('Discard leaves the designed empty state, and the package is listed as discarded with Put back', apE.empty && apE.h === 'Nothing is waiting for you' && apE.list && /1 approved, sent or discarded/.test(apE.decided), JSON.stringify(apE));
  await js(`document.querySelector('#apprDecided').open = true; document.querySelector('[data-undo]').click(); return 1;`); await sleep(1200);
  check('...and Put back brings it back', await js(`return !!document.querySelector('#apprFull .appr-card') && document.querySelector('#apprEmpty').hidden;`));
  await js(`document.querySelector('#apprFull [data-review]').click(); return 1;`);
  const rv = await waitFor(`document.querySelectorAll('#workBox details.fold[open]').length === 4`, 15000) && await js(`const f = [...document.querySelectorAll('#workBox details.fold')]; return { names: f.map(x => x.querySelector('summary').firstChild.textContent.trim()), sums: f.map(x => x.querySelector('.sum')?.textContent), tags: f.map(x => x.querySelector('summary .tag')?.textContent), flag: document.querySelector('#workBox li.flag small')?.textContent, flagBtns: [...document.querySelectorAll('#workBox li.flag [data-cvl]')].map(b => b.textContent), src: document.querySelector('#workBox .cv-lines li:not(.flag) small')?.textContent, pdf: document.querySelector('#cvPdf')?.getAttribute('href'), letter: document.querySelector('#coverText')?.value, copy: !!document.querySelector('#coverCopy'), title: document.querySelector('#detail .d-title').textContent };`);
  check('Review opens the role at its sections, each open: AI evaluation, Tailored CV, Cover letter, Application answers, each labelled and summarised', rv && rv.title === 'Software Engineering Intern' && rv.names.join('|') === 'AI evaluation|Tailored CV|Cover letter|Application answers' && rv.sums.every(Boolean) && rv.tags.slice(0, 3).every(t => /Written by your agent/.test(t)) && rv.tags[3] === 'Waiting in Approvals', JSON.stringify(rv));
  check('...the CV shows each line\'s source, and the line not on the profile is flagged with Remove and Confirm; Download PDF and an editable letter with Copy', rv && /^From your profile: Experience/.test(rv.src) && rv.flag === 'Not found on your profile: remove or confirm' && rv.flagBtns.join() === 'Remove,Confirm' && /\/cv\.pdf$/.test(rv.pdf) && /Dear Quillfeather/.test(rv.letter) && rv.copy && await js(`return /\\/cover\\.pdf$/.test(document.querySelector('#coverPdf')?.getAttribute('href') || '');`), JSON.stringify([rv?.src, rv?.flag, rv?.flagBtns]));
  await js(`document.querySelector('#workBox [data-cvl="confirm"]').click(); return 1;`); await sleep(1500);
  const conf = (await api(B, `/api/work/${encodeURIComponent(ids.rich)}`)).data.work.cv;
  check('...Confirm keeps the line, marked as confirmed by the person', conf.counts.flagged === 0 && conf.counts.confirmed === 1 && await js(`return !document.querySelector('#workBox [data-part="cv"] li.flag') && /Confirmed by you/.test(document.querySelector('#workBox [data-part="cv"] .cv-lines').textContent);`), JSON.stringify(conf.counts));
  { // Approvals as the one place for every application's state (src/applysend.mjs): Approve hands it to the browser
    // extension; the extension's reports (sent here as it sends them, with the pairing key) move it along
    const ek = (await api(B, '/api/access')).data.extKey; const auth = { authorization: `Bearer ${ek}` };
    const cardOf = st => `const c = document.querySelector('#apprFull .appr-card[data-state="${st}"]'); return { group: [...document.querySelectorAll('#apprFull .sub-h')].map(h => h.textContent).join('|'), tags: [...c.querySelectorAll('.made .tag')].map(t => t.textContent), why: c.querySelector('.why').textContent, qs: [...c.querySelectorAll('ul.reasons li')].map(l => l.textContent), acts: [...c.querySelectorAll('.appr-acts > *')].map(b => b.textContent), open: c.querySelector('a.btn')?.getAttribute('href') || null, nav: document.querySelector('#nApprovals').textContent };`;
    await js(`location.hash = '#approvals'; return 1;`); await waitFor(`document.querySelector('#apprFull [data-approve]')`, 15000);
    await js(`document.querySelector('#apprFull [data-approve]').click(); return 1;`);
    const s1 = await waitFor(`document.querySelector('#apprFull .appr-card[data-state="sending"]')`, 15000) && await js(cardOf('sending'));
    check('Approve and fill: the application shows under Sending, "You press Submit", Lookout opened the form in your browser, with Review and Discard', s1 && s1.group === 'Sending 1' && s1.tags.join('|') === 'Sending|You press Submit' && /^Lookout opened the form in your browser .+; the extension is filling it for you to send\.$/.test(s1.why) && s1.acts.join('|') === 'Review|Discard', JSON.stringify(s1));
    const aid = (await api(B, '/api/approvals')).data.active[0]?.id;
    await raw('/api/ext/apply-state', { id: aid, state: 'needs', kind: 'questions', reason: '2 required questions on this form need you: Notice period; Are you willing to relocate?', questions: ['Notice period', 'Are you willing to relocate?'] }, auth);
    const n1 = await waitFor(`document.querySelector('#apprFull .appr-card[data-state="needs"]')`, 15000) && await js(cardOf('needs'));
    check('Needs you: the reason, the questions listed, and Try again, Open the form (a link to the form), Review, Discard; the sidebar counts it', n1 && n1.group === 'Needs you 1' && n1.tags.join('|') === 'Needs you|You press Submit' && /^2 required questions on this form need you/.test(n1.why) && n1.qs.join('|') === 'Notice period|Are you willing to relocate?' && n1.acts.join('|') === 'Try again|Open the form|Review|Discard' && /^https:\/\/jobs\.example\//.test(n1.open || '') && n1.nav === '1', JSON.stringify(n1));
    await js(`document.querySelector('#apprFull [data-retry]').click(); return 1;`);
    check('...Try again sends it back to Sending', await waitFor(`document.querySelector('#apprFull .appr-card[data-state="sending"]') && !document.querySelector('#apprFull .appr-card[data-state="needs"]')`, 15000));
    await raw('/api/ext/apply-state', { id: aid, state: 'filled' }, auth);
    const f1 = await waitFor(`document.querySelector('#apprFull .appr-card[data-state="filled"]')`, 15000) && await js(cardOf('filled'));
    check('Filled: "Filled by Lookout in your browser. Check it and press Submit yourself.", with Open the form, Review, Discard', f1 && f1.group === 'Filled: press Submit yourself 1' && f1.tags[0] === 'Filled' && f1.why === 'Filled by Lookout in your browser. Check it and press Submit yourself.' && f1.acts.join('|') === 'Open the form|Review|Discard', JSON.stringify(f1));
    await raw('/api/ext/apply-state', { id: aid, state: 'sent', by: 'person' }, auth);
    check('Sent: it leaves the list, and Everything sent records it as sent by you', await waitFor(`!document.querySelector('#apprFull .appr-card') && /Sent by you/.test(document.querySelector('#apprRecordList').textContent)`, 15000), await js(`return document.querySelector('#apprRecordList').textContent.slice(0, 200);`));
  }
  await js(`location.hash = '#job:${ids.plain}'; return 1;`); await waitFor(`document.querySelector('#detail .d-title')?.textContent === 'Software Engineer'`, 15000); await sleep(1500);
  check('a role with nothing prepared shows one quiet line saying how to get it, linked to the AI card', await js(`const w = document.querySelector('#workBox'); return !w.querySelector('details') && /Nothing prepared for this role yet/.test(w.textContent) && !!w.querySelector('[data-to="agentChoice"]');`), await js(`return document.querySelector('#workBox')?.textContent;`));
  // What goes on the CV, for this role: who chooses (starting from the profile's choice), and a checklist unless the agent decides
  const pk0 = await js(`const p = document.querySelector('#picksBox [data-part="cvpicks"]'); p.open = true; await w(200); return { sum: p.querySelector('.sum').textContent, on: p.querySelector('#pkSeg button.on')?.textContent, boxes: p.querySelectorAll('[data-pk]').length, chips: p.querySelectorAll('[data-pkskill]').length };`);
  check('a role window shows What goes on the CV: Agent decides (the profile\'s default), and nothing to tick', pk0.sum === 'Agent decides' && pk0.on === 'Agent decides' && pk0.boxes === 0 && pk0.chips === 0, JSON.stringify(pk0));
  await js(`document.querySelector('#pkSeg [data-v="assist"]').click(); return 1;`); await waitFor(`document.querySelector('#picksBox [data-pk]')`, 10000);
  const pk1 = await js(`const p = document.querySelector('#picksBox [data-part="cvpicks"]'); return { open: p.open, sum: p.querySelector('.sum').textContent, exp: [...p.querySelectorAll('[data-pk="experience"]')].map(c => c.checked), chips: [...p.querySelectorAll('[data-pkskill]')].map(b => b.dataset.pkskill), hint: p.querySelector('.pref small').textContent };`);
  check('Agent assists: a checklist from the profile (each entry ticked) and the skills as chips, saved for this role', pk1.open && pk1.sum === 'Agent assists for this role' && pk1.exp.join() === 'true' && pk1.chips.includes('Docker') && /suggestion/.test(pk1.hint), JSON.stringify(pk1));
  await js(`document.querySelector('#picksBox [data-pk="experience"]').click(); return 1;`); await sleep(1200);
  await js(`document.querySelector('#picksBox [data-pkskill="Docker"]').click(); return 1;`); await sleep(1200);
  await js(`document.querySelector('#pkSeg [data-v="you"]').click(); return 1;`); await sleep(1200);
  const pk2 = (await api(B, `/api/work/${encodeURIComponent(ids.plain)}`)).data.picks;
  const pk2ui = await js(`const p = document.querySelector('#picksBox [data-part="cvpicks"]'); return { sum: p.querySelector('.sum').textContent, exp: [...p.querySelectorAll('[data-pk="experience"]')].map(c => c.checked), off: p.querySelector('#pkSkillsBack') ? p.textContent.match(/Taken off: ([^.]*)/)?.[1] : '' };`);
  check('...unticking an entry, taking a skill off and choosing You decide are kept for this role and shown', pk2.mode === 'you' && pk2.picked.experience.length === 0 && pk2.skillsOff.join() === 'Docker' && pk2ui.sum === 'You decide for this role' && pk2ui.exp.join() === 'false' && pk2ui.off === 'Docker', JSON.stringify([pk2.mode, pk2.picked, pk2.skillsOff, pk2ui]));
  await js(`document.querySelector('#pkSkillsBack').click(); return 1;`); await sleep(1200);
  check('...and Put them back returns the skills', (await api(B, `/api/work/${encodeURIComponent(ids.plain)}`)).data.picks.skillsOff.length === 0);
  await js(`document.querySelector('#pkSeg [data-v="agent"]').click(); return 1;`); await sleep(1000);
  // a rule of the person's that sets this role aside and labels it with the words of a CV control changes nothing in them
  {
    const co = (await tool('get_role', { role_id: ids.plain })).data.company.name;
    const sr = await api(B, '/api/yours', { what: 'rule', rule: { name: 'You decide', if: [{ fact: 'company', op: 'is', value: [co] }], then: [{ do: 'aside' }, { do: 'label', text: 'Agent decides' }] } });
    // saved here, not in the page, so the page is loaded again to read it (the page that saves a rule updates itself)
    await js(`location.hash = '#job:${ids.plain}'; location.reload(); return 1;`); await sleep(1500);
    await waitFor(`document.querySelector('#detail .d-title')?.textContent === 'Software Engineer' && document.querySelector('#pkSeg') && document.querySelector('#detail .matchcard .tag')`, 15000);
    await js(`document.querySelector('#picksBox [data-part="cvpicks"]').open = true; document.querySelector('#pkSeg [data-v="you"]').click(); return 1;`); await sleep(1200);
    const rl = await js(`const p = document.querySelector('#picksBox [data-part="cvpicks"]'); return { label: [...document.querySelectorAll('#detail .matchcard .tag')].map(t => t.textContent), card: document.querySelector('#detail .matchcard b')?.textContent, segs: document.querySelectorAll('#detail .seg').length, on: p.querySelector('#pkSeg button.on')?.textContent, sum: p.querySelector('.sum').textContent, boxes: p.querySelectorAll('[data-pk]').length };`);
    const rlApi = (await api(B, `/api/work/${encodeURIComponent(ids.plain)}`)).data.picks;
    check('a rule that sets the role aside and labels it "Agent decides" leaves the role window\'s CV controls as they are: they save, and show the person\'s choice', sr.status === 200 && rl.label.includes('Agent decides') && /^Set aside/.test(rl.card || '') && rl.segs === 1 && rl.on === 'You decide' && rl.sum === 'You decide for this role' && rl.boxes > 0 && rlApi.mode === 'you', JSON.stringify([sr.status, rl, rlApi.mode]));
    await js(`document.querySelector('#pkSeg [data-v="agent"]').click(); return 1;`); await sleep(1000);
    for (const r of (await api(B, '/api/yours')).data.rules) await api(B, '/api/yours', { what: 'deleteRule', id: r.id });
  }
  // Settings: the connect command, the status line, the switch; Applying per profile
  await js(`location.hash = '#settings'; return 1;`); await waitFor(`document.querySelector('#agentCmd')?.textContent`, 15000); await sleep(800);
  const ag = await js(`return { cmd: document.querySelector('#agentCmd').textContent, line: document.querySelector('#agentLine').textContent, sw: document.querySelector('#agentContact').checked, inUse: !document.querySelector('#agentInUse').hidden, status: document.querySelector('#aiStatus').textContent };`);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'lookout-ui-connect-'));
  const run = spawnSync(`${ag.cmd} --print --home "${home}"`, { shell: true, encoding: 'utf8', timeout: 60000 });
  check('the AI card shows the connect command that works here (it runs, and prints the entry), and the agent as connected', ag.cmd === (await import('../src/connect.mjs')).lookoutCommand(APP, `connect --port ${PORTN}`) && /lookout\.mjs" connect --port/.test(ag.cmd) && run.status === 0 && /"lookout"/.test(run.stdout) && /Nothing was written/.test(run.stdout) && /^Connected: Claude Code, last seen/.test(ag.line) && ag.inUse && ag.sw === true && /Your agent, Claude Code/.test(ag.status), JSON.stringify(ag) + ' | ' + (run.stderr || '').slice(0, 200));
  await removeDir(home);
  await js(`document.querySelector('#agentContact').click(); return 1;`); await sleep(1000);
  check('the contact-details switch is on by default and saves when switched off', (await api(B, '/api/connect')).data.contactDetails === false);
  await api(B, '/api/settings', { agentContact: false });
  const AP_READ = `const c = document.querySelector('#applyCard'); return { mode: c.querySelector('#apMode button.on')?.dataset.v, min: c.applyMinScore ? 'there' : 'gone', daily: c.applyDaily.value, first: c.applyFirstN.value, pause: c.querySelector('#apPause').checked, fitOnly: /Only roles that fit your profile/.test(c.textContent) };`;
  const ap0 = await js(AP_READ);
  check('Apply for me is marked Beta, on its button and in what it means', await js(`const b = document.querySelector('#apMode [data-v=auto] .beta'); return b?.textContent === 'Beta' && /It is in beta/.test(document.querySelector('#apWarn').textContent);`));
  check('Applying starts at Ask me first, only roles that fit (no match minimum), 5 a day, none held back first, not paused, and states what Apply for me means', ap0.mode === 'ask' && ap0.min === 'gone' && ap0.fitOnly && ap0.daily === '5' && ap0.first === '0' && ap0.pause === false && await js(`return /cannot be recalled/.test(document.querySelector('#apWarn').textContent) && /terms do not allow automated applications/.test(document.querySelector('#apWarn').textContent) && /stops at a sign-in or a bot check/.test(document.querySelector('#apWarn').textContent);`), JSON.stringify(ap0));
  await js(`window.confirm = () => true; const c = document.querySelector('#applyCard'); c.querySelector('#apMode [data-v=auto]').click(); await w(800);
    for (const [k, v] of [['applyDaily', '3'], ['applyFirstN', '2']]) { c[k].value = v; c[k].dispatchEvent(new Event('change', { bubbles: true })); await w(700); }
    c.querySelector('#apPause').click(); await w(800); return 1;`);
  const want2 = { mode: 'auto', min: 'gone', daily: '3', first: '2', pause: true, fitOnly: true };
  const ap1 = await js(AP_READ); const apSrv = (await api(B, '/api/meta')).data.settings;
  check('every Applying control saves, and is what the connector tells the agent', JSON.stringify(ap1) === JSON.stringify(want2) && apSrv.applyMode === 'auto' && !('applyMinScore' in apSrv) && apSrv.applyDaily === 3 && apSrv.applyFirstN === 2 && apSrv.applyPaused === true && (await tool('get_apply_rules', {})).data.mode === 'Apply for me', JSON.stringify(ap1));
  await js(`location.reload(); return 1;`); await sleep(1500); await js(`location.hash = '#settings'; return 1;`); await waitFor(`document.querySelector('#apMode button.on')`, 15000); await sleep(800);
  check('...comes back after a reload', JSON.stringify(await js(AP_READ)) === JSON.stringify(want2));
  const oth = await api(B, '/api/profiles', { action: 'create', label: 'Applying Other' }); const othId = oth.data.profiles?.find(x => x.active)?.id;
  await js(`location.reload(); return 1;`); await sleep(1500); await js(`location.hash = '#settings'; return 1;`); await waitFor(`document.querySelector('#apMode button.on')`, 15000); await sleep(800);
  const apO = await js(AP_READ);
  await api(B, '/api/profiles', { action: 'switch', id: 'p1' }); await api(B, '/api/profiles', { action: 'delete', id: othId });
  await js(`location.reload(); return 1;`); await sleep(1500); await js(`location.hash = '#settings'; return 1;`); await waitFor(`document.querySelector('#apMode button.on')`, 15000); await sleep(800);
  const apBack = await js(AP_READ);
  check('...and belongs to the open profile: another profile starts at the defaults, and switching back brings these back', JSON.stringify(apO) === JSON.stringify(ap0) && JSON.stringify(apBack) === JSON.stringify(want2), JSON.stringify([apO, apBack]));
  await api(B, '/api/settings', { applyMode: 'ask', applyDaily: 5, applyFirstN: 0, applyPaused: false });
  await js(`location.hash = '#jobs'; return 1;`); await sleep(800);

  // ---------------------------------------------------------------- a company's page and its reputation (design/mockup-8)
  // The agent is connected (above). Its answers go in through the connector's own route, as mcp/server.mjs sends them.
  const roleOf = co => jobs.find(j => j.company === co);
  const REP = `const f = document.querySelector('#repRole'); if (!f) return null; if (!f.open) { f.open = true; await w(150); } return { sum: f.querySelector('summary .sum')?.textContent || '', tag: f.querySelector('summary .tag')?.textContent || '', text: f.textContent.replace(/\\s+/g, ' '), look: !!f.querySelector('[data-rep-look]'), cancel: !!f.querySelector('[data-rep-cancel]'), links: [...f.querySelectorAll('.rep-out a')].map(a => a.href), good: f.querySelectorAll('.rep-col:not(.bad) .rep-list li').length, bad: f.querySelectorAll('.rep-col.bad .rep-list li').length, more: f.querySelector('.rep-more')?.textContent || '' };`;
  // open a role, and wait for its own Reputation section (the one before may still be on screen for a moment)
  const openRep = async (id, co) => { await js(`location.hash = '#job:${id}'; return 1;`); await sleep(300); return waitFor(`(document.querySelector('#detail .d-co')?.textContent || '').startsWith(${JSON.stringify(co)}) && document.querySelector('#repRole summary .sum')`, 15000); };
  const tide = roleOf('Tidewater Robotics');
  await openRep(tide.id, tide.company);
  const r0 = await js(REP);
  const order = await js(`const kids = [...document.querySelector('#detail .d-body').children]; const i = el => kids.indexOf(el); const contact = kids.find(k => k.querySelector?.('#contacts')); return i(document.querySelector('#workBox')) < i(document.querySelector('#repBox')) && i(document.querySelector('#repBox')) < i(contact);`);
  check('a role has a Reputation section after the AI parts and before Contact: not looked up yet, one button, and who will do it', order && r0?.sum === 'Not looked up yet' && r0.look && /Reads what is written about one company at a time\./.test(r0.text) && /Your agent will do this\./.test(r0.text), JSON.stringify(r0).slice(0, 300));
  check('...with Lookout\'s own hiring history and the six search links, which need no AI', /Open roles: 6 now, 6 new in the last 30 days\./.test(r0?.text) && r0.links.length === 6 && r0.links[0] === 'https://www.glassdoor.co.in/Search/results.htm?keyword=Tidewater%20Robotics' && r0.links[5] === 'https://hn.algolia.com/?q=Tidewater%20Robotics' && /These sites refuse automated readers, so Lookout links to them instead of reading them\./.test(r0.text), r0?.links.join(' '));
  await js(`document.querySelector('#repRole [data-rep-look]').click(); return 1;`); await waitFor(`/Waiting for your agent/.test(document.querySelector('#repRole')?.textContent || '')`, 10000);
  const r1 = await js(REP);
  check('Look up reputation, with runs off: "Waiting for your agent", when it was asked, Cancel, and what to tell the agent', r1.sum === 'Waiting for your agent' && r1.cancel && /Asked on \d{1,2} [A-Z][a-z]{2} \d{4} at \d\d:\d\d\./.test(r1.text) && /Or tell your agent: look up the reputation of Tidewater Robotics/.test(r1.text) && (await tool('reputation_requests', {})).data.total === 1, r1.text.slice(0, 240));
  await js(`document.querySelector('#repRole [data-rep-cancel]').click(); return 1;`); await waitFor(`document.querySelector('#repRole [data-rep-look]')`, 10000);
  check('...Cancel takes the request back', (await tool('reputation_requests', {})).data.total === 0 && (await js(REP)).sum === 'Not looked up yet');
  // the company page, from the link beside the company's name
  await js(`document.querySelector('#detail .d-cop').click(); return 1;`);
  const coOk = await waitFor(`!document.querySelector('#v-company').classList.contains('hidden') && document.querySelector('#coPage #rep')`, 15000);
  const co0 = await js(`return { hash: location.hash, title: document.querySelector('#coTitle').textContent, back: document.querySelector('#coBack').textContent, facts: [...document.querySelectorAll('#coPage .co-facts .fact span')].map(s => s.textContent), hist: [...document.querySelectorAll('#coPage .rep-hist li')].map(l => l.firstChild.textContent), roles: document.querySelectorAll('#coPage .mini').length, more: document.querySelector('#coRolesAll')?.textContent || '', nav: document.querySelector('.nav a.on')?.dataset.view, ask: !!document.querySelector('#rep [data-rep-look]') };`);
  check('"Company page" beside the company\'s name opens its own page at its own address: Back names the role; its facts, Reputation, hiring history and open roles', coOk && co0.hash === '#company:Tidewater%20Robotics' && co0.title === 'Tidewater Robotics' && co0.back === `Back to ${tide.title}` && ['Open roles', 'Funding', 'Website'].every(k => co0.facts.includes(k)) && !co0.facts.includes('Founders') /* its only founder name is one marked "Check this" */ && co0.ask && ['Open roles now', 'New roles in the last 30 days', 'Taken down by the employer in the last 60 days', 'Posted again after the employer took it down', 'Earliest role on file'].every(k => co0.hist.includes(k)) && co0.roles === 4 && co0.more === 'Show all 6' && co0.nav === 'jobs', JSON.stringify(co0));
  await js(`document.querySelector('#coRolesAll').click(); return 1;`); await sleep(800);
  check('...Show all 6 lists every open role', await js(`return document.querySelectorAll('#coPage .mini').length === 6;`));
  const dayAgo = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const pt = (text, n, site = 'Example Forum', more = []) => ({ text, sources: [{ name: site, url: `https://${site.toLowerCase().replace(/\W+/g, '')}.example/t/${n}`, date: dayAgo(n) }, ...more] });
  const sv = await tool('save_reputation', { company: 'Tidewater Robotics',
    good: [pt('A former intern says the mentoring was close.', 20), pt('The team writes that on-call is one week in six.', 120, 'Example Blog'), pt('Interns ship to real robots in their first month.', 200, 'Example Reviews', [{ name: 'Example Forum', url: 'https://exampleforum.example/t/201', date: dayAgo(230) }]), pt('A profile of the founders says they built the team around new graduates.', 900, 'Example News')],
    bad: [pt('Two former engineers say the weeks before a pilot meant weekend work.', 15), pt('A news report says 18 people in sales were let go.', 130, 'Example News'), pt('Applicants say the take-home task took about two days.', 250), pt('Former staff describe frequent changes of direction in the first year.', 1100, 'Example Reviews')],
    pay: [{ quote: 'The offer came in below what the recruiter said on the first call.', source: { name: 'Example Forum', url: 'https://exampleforum.example/t/31', date: dayAgo(31) } }, { quote: 'Intern stipend was 40k a month when I was there.', source: { name: 'Example Forum', url: 'https://exampleforum.example/t/180', date: dayAgo(180) } }],
    read: [{ name: 'Example Forum', url: 'https://exampleforum.example/t/20', date: dayAgo(20), via: 'search' }] });
  check('an agent\'s answer is saved through the connector', sv.status === 200 && sv.data.saved === true, JSON.stringify(sv.data).slice(0, 200));
  await waitFor(`/Written by your agent, so check it/.test(document.querySelector('#rep')?.textContent || '')`, 15000);
  const co1 = await js(`const r = document.querySelector('#rep'); const top = [...r.querySelectorAll(':scope > .rep-cols .rep-col')]; return { note: r.querySelector('.ai-note b')?.textContent, who: r.querySelector('.rep-who span')?.textContent, again: r.querySelector('.rep-who .btn')?.textContent, cols: top.map(c => c.querySelector('h5').textContent), good: top[0]?.querySelectorAll('li').length, bad: top[1]?.querySelectorAll('li').length, firstGood: top[0]?.querySelector('li p')?.textContent, old: r.querySelector('.rep-old h4')?.textContent, oldNote: r.querySelector('.rep-old .fine')?.textContent, oldN: r.querySelectorAll('.rep-old li').length, pay: r.querySelectorAll('.rep-quotes li').length, quote: r.querySelector('.rep-quotes blockquote')?.textContent, meta: r.querySelector('.rep-list .rep-meta')?.textContent.replace(/\\s+/g, ' '), readIt: [...r.querySelectorAll('.rep-meta a')].filter(a => a.textContent === 'read it' && /^https:/.test(a.href)).length, two: [...r.querySelectorAll('.rep-meta')].some(m => /2 sources:/.test(m.textContent)), read: r.querySelector('.rep-read')?.textContent.replace(/\\s+/g, ' '), pages: r.querySelector('.rep-pages summary')?.textContent, text: r.textContent };`);
  check('Results on the company page: labelled as written by your agent, by whom and when, with Look up again; good and bad points of the last two years, newest first', co1.note === 'Written by your agent, so check it.' && /^Written by your agent \(Claude Code\) on \d{1,2} [A-Z][a-z]{2} \d{4}\.$/.test(co1.who) && co1.again === 'Look up again' && co1.cols.join('|') === 'Good pointslast two years, newest first|Bad pointslast two years, newest first' && co1.good === 3 && co1.bad === 3 && co1.firstGood === 'A former intern says the mentoring was close.', JSON.stringify(co1).slice(0, 400));
  check('...each point with its date, its site, "one source" or how many, and "read it" for each page', /^[A-Z][a-z]{2} \d{4}·Example Forum·one source·read it$/.test(co1.meta.replace(/\s*·\s*/g, '·')) && co1.two && co1.readIt >= 9, co1.meta);
  check('...points older than two years apart, pay remarks quoted as written, and what was read with every page', co1.old === 'Older than two years' && /^Written before [A-Z][a-z]+ \d{4}\. Kept apart/.test(co1.oldNote) && co1.oldN === 2 && co1.pay === 2 && co1.quote === '“The offer came in below what the recruiter said on the first call.”' && /Read by Lookout: Hacker News could not be read/.test(co1.read) && /Found by the AI's search: Example Forum \(\d+ pages?\)/.test(co1.read) && /^Show all \d+ pages that were read$/.test(co1.pages), JSON.stringify([co1.oldNote, co1.read, co1.pages]));
  check('...and no score, rating, stars, tally or verdict anywhere on it', !/\bscore\b|rating|stars?\b|\/5\b|verdict|open source/i.test(co1.text));
  await js(`document.querySelector('#coBack').click(); return 1;`);
  check('Back returns to the role, still open', await waitFor(`location.hash === '#jobs' && document.querySelector('#detail .d-title')?.textContent === ${JSON.stringify(tide.title)} && !document.querySelector('#v-jobs').classList.contains('hidden')`, 10000));
  await waitFor(`/Written by your agent/.test(document.querySelector('#repRole summary .tag')?.textContent || '')`, 10000);
  const r2 = await js(REP);
  check('...and its Reputation section shows the short version: the two newest good and bad points, and the way to the rest', r2.tag === 'Written by your agent' && /^8 points from \d+ pages · \d{1,2} [A-Z][a-z]{2} \d{4}$/.test(r2.sum) && r2.good === 2 && r2.bad === 2 && r2.more === 'Show all 8 points on the Tidewater Robotics page, with 2 older than two years, 2 remarks about pay and what was read.' && !/newest of/.test(r2.text), JSON.stringify([r2.sum, r2.more]));
  // nothing found, on both screens
  await tool('save_reputation', { company: 'Kestrel Systems', good: [], bad: [], pay: [], read: [{ name: 'Example Forum', url: 'https://exampleforum.example/k/1', via: 'search' }], nothingFound: true });
  await openRep(ids.plain, 'Kestrel Systems'); const rn = await js(REP);
  check('Nothing found, in a role: who looked and when, plainly, and the way to what was read', rn.sum === 'Nothing found' && /Looked up by your agent \(Claude Code\) on /.test(rn.text) && /Nothing that was read says anything about working at Kestrel Systems\./.test(rn.text) && /Open the Kestrel Systems page to see what was read\./.test(rn.text), rn.text.slice(0, 300));
  await js(`location.hash = '#company:Kestrel%20Systems'; return 1;`); await waitFor(`/Nothing found/.test(document.querySelector('#rep')?.textContent || '')`, 10000);
  check('...and on its page, with what was read', await js(`return /What was read/.test(document.querySelector('#rep').textContent) && document.querySelector('#coBack').textContent === 'Back to Jobs';`));
  await js(`history.back(); return 1;`); await sleep(800);
  // Settings: Let Lookout start your agent, off at first
  await js(`location.hash = '#settings'; return 1;`); await waitFor(`document.querySelector('#runWhy')?.textContent && !document.querySelector('#runOn').disabled`, 15000);
  const rs0 = await js(`return { on: document.querySelector('#runOn').checked, cls: document.querySelector('#runOn').className, more: document.querySelector('#runMore').hidden, why: document.querySelector('#runWhy').textContent, inAi: !!document.querySelector('#aiForm #runRow') };`);
  check('Settings, AI: "Let Lookout start your agent" is the app\'s switch, off at first, in the AI card; its limits show only when it is on', rs0.on === false && rs0.cls === 'switch' && rs0.more === true && rs0.inAi && /Lookout starts Claude Code once, in the background/.test(rs0.why), JSON.stringify(rs0));
  await js(`window.confirm = () => true; document.querySelector('#runOn').click(); return 1;`); await waitFor(`!document.querySelector('#runMore').hidden`, 10000);
  const rs1 = await js(`const m = document.querySelector('#runMore'); return { perDay: document.querySelector('#runPerDay').value, minutes: document.querySelector('#runMinutes').value, budget: document.querySelector('#runBudget').value, rep: document.querySelector('#runRep').checked, prog: [...m.querySelectorAll('#runProgSeg button')].map(b => b.textContent + (b.disabled ? ' (off)' : '') + (b.classList.contains('on') ? ' (on)' : '')), text: m.textContent.replace(/\\s+/g, ' ') };`);
  check('...on: which program (Claude Code; Gemini CLI and Codex not supported yet), 10 runs a day, 5 minutes, $0.50, for looking up reputation, and what the agent may do in these runs', rs1.perDay === '10' && rs1.minutes === '5' && rs1.budget === '0.50' && rs1.rep && rs1.prog.join('|') === 'Claude Code (on)|Gemini CLInot supported yet (off)|Codexnot supported yet (off)' && /may only search and read the web and save what it found into Lookout\. It cannot run commands or change files\./.test(rs1.text) && /The program's own estimate/.test(rs1.text) && /your own plan or credits/.test(rs1.text) && (await api(B, '/api/agent-runs')).data.settings.on === true, JSON.stringify(rs1).slice(0, 300));
  await js(`const i = document.querySelector('#runPerDay'); i.value = '4'; i.dispatchEvent(new Event('change', { bubbles: true })); return 1;`); await sleep(1000);
  check('...a limit saves as it changes', (await api(B, '/api/agent-runs')).data.settings.perDay === 4);
  // a run from the window: Lookout starts the stand-in program, which saves through the connector
  const bram = roleOf('Bramblecode'); await openRep(bram.id, bram.company);
  check('with it on, the role says Lookout starts the program now', /Your agent will do this\. Lookout starts Claude Code now\./.test((await js(REP)).text));
  await js(`document.querySelector('#repRole [data-rep-look]').click(); return 1;`);
  check('...and Look up reputation runs it at once: the answer appears, written by your agent (Claude Code)', await waitFor(`/Written by your agent/.test(document.querySelector('#repRole summary .tag')?.textContent || '') && /Written by your agent \\(Claude Code\\)/.test(document.querySelector('#repRole').textContent)`, 20000), await js(`return document.querySelector('#repRole')?.textContent.slice(0, 200);`));
  const lumen = roleOf('Lumen Harbor'); await openRep(lumen.id, lumen.company);
  await js(`document.querySelector('#repRole [data-rep-look]').click(); return 1;`);
  const waitShown = await waitFor(`/Looking up Lumen Harbor\\. Lookout started Claude Code/.test(document.querySelector('#repRole')?.textContent || '') && document.querySelector('#repRole [data-rep-cancel]')`, 10000);
  check('a run that is going shows "Looking up" with Cancel, in the role and on the company page', waitShown && (await js(`return document.querySelector('#repRole summary .sum').textContent;`)) === 'Looking up…' && (await api(B, `/api/company?name=${encodeURIComponent('Lumen Harbor')}`)).data.reputation.state === 'wait');
  await js(`document.querySelector('#repRole [data-rep-cancel]').click(); return 1;`); await waitFor(`document.querySelector('#repRole [data-rep-look]')`, 10000); await sleep(1500);
  const runsA = (await api(B, '/api/agent-runs')).data;
  check('...Cancel stops it and takes the request back', runsA.runs.some(x => x.company === 'Lumen Harbor' && x.status === 'cancelled') && (await js(REP)).sum === 'Not looked up yet', JSON.stringify(runsA.runs.map(x => [x.company, x.status])));
  const saff = roleOf('Saffron Stack'); await openRep(saff.id, saff.company);
  await js(`document.querySelector('#repRole [data-rep-look]').click(); return 1;`);
  check('a run that ends in an error says so plainly, and the request waits for the agent', await waitFor(`/Claude Code reported an error: API Error: 401 made-up authentication error\\. The request waits for your agent\\./.test(document.querySelector('#repRole')?.textContent || '') && /Waiting for your agent/.test(document.querySelector('#repRole').textContent)`, 15000), await js(`return document.querySelector('#repRole')?.textContent.slice(0, 300);`));
  const cind = roleOf('Cinderbyte'); await openRep(cind.id, cind.company);
  await js(`document.querySelector('#repRole [data-rep-look]').click(); return 1;`);
  check('...and so does one that ends without saving anything', await waitFor(`/Claude Code's run ended without saving a result\\. The request waits for your agent\\./.test(document.querySelector('#repRole')?.textContent || '')`, 15000));
  await api(B, '/api/agent-runs/settings', { perDay: (await api(B, '/api/agent-runs')).data.today });
  const mar = roleOf('Marlowe Data'); await openRep(mar.id, mar.company);
  await js(`document.querySelector('#repRole [data-rep-look]').click(); return 1;`);
  check('with the day\'s limit reached, no run starts: it says so, and the request waits for the agent', await waitFor(`/Today's limit of \\d+ runs? is reached, so Lookout did not start your agent\\. The request waits for your agent\\./.test(document.querySelector('#repRole')?.textContent || '')`, 10000));
  await js(`location.hash = '#settings'; return 1;`); await waitFor(`document.querySelector('#runList .alert-row')`, 15000); await sleep(500);
  const runRows = await js(`return [...document.querySelectorAll('#runList .alert-row')].map(r => [...r.querySelectorAll('b, small, .mono')].map(x => x.textContent).join(' ').replace(/\\s+/g, ' '));`);
  const runFull = await js(`return { rows: [...document.querySelectorAll('#runList .alert-row')].map(r => r.textContent.replace(/\\s+/g, ' ')), model: document.querySelector('#runModel')?.textContent || '', tip: document.querySelector('#runList .alert-row[title]')?.title || '' };`);
  check('Settings says the model runs use (Sonnet, no choice), and each run shows the model the program reported, its tokens on hover', runFull.model === 'Model: Sonnet' && runFull.rows.filter(t => /claude-made-up-model-1/.test(t)).length >= 3 && /Tokens: 12 in, 345 out, 4,100 written to the cache, 9,000 read from it\./.test(runFull.tip), JSON.stringify(runFull).slice(0, 400));
  check('Settings lists every run: when, what for, how it ended, time taken and reported cost', runRows.length === 4 && runRows.some(t => /Reputation of Bramblecode Saved a result · took .+ · \$0\.0123 as reported by Claude Code/.test(t)) && runRows.some(t => /Lumen Harbor.*Cancelled by you/.test(t)) && runRows.some(t => /Saffron Stack.*Reported an error: API Error: 401/.test(t)) && runRows.some(t => /Cinderbyte.*Ended without saving a result/.test(t)) && runRows.every(t => /\d{1,2} [A-Z][a-z]{2} \d{4} \d\d:\d\d/.test(t)), runRows.join(' || '));
  const runsPlain = await fetch(B + '/api/agent-runs/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: true, perDay: 100 }) });
  const runsAgent = await raw('/api/agent-runs/settings', { perDay: 100 }, { authorization: `Bearer ${AKEY}` });
  check('these settings change only from Lookout\'s own page: a request without its Origin, or from an agent, is refused', runsPlain.status === 403 && runsAgent.status === 403 && (await api(B, '/api/agent-runs')).data.settings.perDay !== 100, `${runsPlain.status} ${runsAgent.status}`);
  // "Make my CV for this role" and "Prepare this application" in the role window (src/rolerun.mjs), with the stand-in program
  // (the reputation requests still waiting are taken back first: with the day's limit lifted one of them could start and
  // take the one place a run has)
  for (const c of ['Saffron Stack', 'Cinderbyte', 'Marlowe Data']) await api(B, '/api/reputation/cancel', { company: c });
  for (let i = 0; i < 40 && (await api(B, '/api/agent-runs')).data.running.length; i++) await sleep(250);
  await api(B, '/api/agent-runs/settings', { perDay: 100 });
  await js(`location.hash = '#settings'; return 1;`); await waitFor(`document.querySelector('#runKinds')?.textContent`, 10000);
  const rk = await js(`return { kinds: document.querySelector('#runKinds').textContent, cv: document.querySelector('#runCv').checked, prep: document.querySelector('#runPrep').checked, cls: document.querySelector('#runCv').className };`);
  check('Settings: a switch each for making a CV and preparing an application (on under the main one), and each kind\'s own limits beside the shared ones', rk.cv && rk.prep && rk.cls === 'switch' && /a tuning review up to 15 minutes and \$1\.50; preparing an application up to 10 minutes and \$1\.00; a CV up to 8 minutes and \$0\.75; filling a form in your browser with no time limit and not counted in the runs a day, stopped only if it reaches \$5\.00\./.test(rk.kinds), JSON.stringify(rk));
  const fyRole = (await tool('for_you', { per: 5 })).data.roles[0];
  await js(`location.hash = '#job:${fyRole.id}'; return 1;`);
  const rrShown = await waitFor(`document.querySelector('#runBox [data-rr="cv"]') && document.querySelector('#runBox [data-rr="prepare"]')`, 15000);
  // (the role window can be drawn again while it loads: read the box once it holds both buttons)
  await waitFor(`/Prepare this application/.test(document.querySelector('#runBox')?.textContent || '')`, 10000);
  const rr0 = await js(`return (document.querySelector('#runBox')?.textContent || '').replace(/\\s+/g, ' ');`);
  // (the box is drawn again as the role window loads its parts, so the check waits for the words rather than reading once)
  const rrWords = await waitFor(`(t => /Make my CV for this role/.test(t) && /Prepare this application/.test(t) && /up to 8 min and \\$0\\.75/.test(t) && /It never opens or sends the form/.test(t))(document.querySelector('#runBox')?.textContent || '')`, 20000);
  check('a role window shows both buttons, what each makes and its limits', rrShown && rrWords, rr0.slice(0, 300) || await js(`return (document.querySelector('#runBox')?.textContent || '(no box)').slice(0, 300);`));
  const rrWhy = (await api(B, `/api/role-run?id=${encodeURIComponent(fyRole.id)}`)).data;
  await waitFor(`document.querySelector('#runBox [data-rr="cv"]') && !document.querySelector('#runBox [data-rr="cv"]').disabled`, 10000);
  await js(`document.querySelector('#runBox [data-rr="cv"]').click(); return 1;`);
  await sleep(500); const rrToasts = await js(`return [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ');`);
  note('role run before the click', `${JSON.stringify({ cv: rrWhy.cv?.why, state: rrWhy.cv?.state })} toasts: ${rrToasts}`);
  check('Make my CV for this role: the agent makes it with nothing to answer; the window says it is done, and the CV shows below, labelled as made by the agent in a run Lookout started, with its note', await waitFor(`/Your agent made the CV below/.test(document.querySelector('#runBox')?.textContent || '') && /Made by your agent \\(Claude Code\\) in a run Lookout started/.test(document.querySelector('#workBox')?.textContent || '') && /Made by the stand-in agent for a test/.test(document.querySelector('#workBox')?.textContent || '')`, 30000), await js(`return (document.querySelector('#runBox')?.textContent || '').slice(0, 300);`));
  await js(`document.querySelector('#runBox [data-rr="prepare"]').click(); return 1;`);
  check('Prepare this application: done, and it says the package waits in Approvals', await waitFor(`/It waits in Approvals/.test(document.querySelector('#runBox')?.textContent || '')`, 30000) && (await api(B, '/api/approvals')).data.waiting.some(x => x.jobId === fyRole.id), await js(`return (document.querySelector('#runBox')?.textContent || '').slice(0, 300);`));
  // with Apply for me on, the same button is "Apply for me": it prepares, then the browser extension sends it (src/applysend.mjs)
  await api(B, '/api/settings', { applyMode: 'auto', applyPaused: false });
  await js(`location.hash = '#jobs'; await w(400); location.hash = '#job:${fyRole.id}'; return 1;`);
  const am = await waitFor(`/^Apply for me( again)?$/.test(document.querySelector('#runBox [data-rr="prepare"]')?.textContent || '')`, 15000) && await js(`return { btn: document.querySelector('#runBox [data-rr="prepare"]').textContent, cv: document.querySelector('#runBox [data-rr="cv"]').textContent, txt: document.querySelector('#runBox').textContent.replace(/\\s+/g, ' '), link: !!document.querySelector('#runBox [data-to="extCard"]') };`);
  check('with Apply for me on, the role\'s second button reads Apply for me, and says what happens (Lookout opens the form, the extension fills it, attaches the CV and presses Submit) and what it needs, linked to the place to fix it', am && /^Apply for me( again)?$/.test(am.btn) && /Make|CV/.test(am.cv) && /Then Lookout opens the form in your browser, and its extension fills it, attaches the CV and presses Submit/.test(am.txt) && (/The browser extension is (not paired with Lookout yet|paired but not allowed to act by itself)/.test(am.txt) ? am.link : true), JSON.stringify(am).slice(0, 500));
  await api(B, '/api/settings', { applyMode: 'ask' });
  await api(B, '/api/agent-runs/settings', { on: false, perDay: 10 });
  for (const c of ['Saffron Stack', 'Cinderbyte', 'Marlowe Data']) await api(B, '/api/reputation/cancel', { company: c });

  // ---------------------------------------------------------------- Keeping the rules sharp (src/tuning.mjs, RULES.md 4.7)
  {
    const tExtKey = (await api(B, '/api/access')).data.extKey;
    const tBody = 'We are a small team building tools for clinics. You will review work with others, write clear notes, and talk to the people who use what we make. We value care, plain writing and steady progress over speed. ';
    const addRole = async (word, k) => { const r = await fetch(B + '/api/ext/save', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + tExtKey }, body: JSON.stringify({ page: { url: `https://jobs.example/tune/${word}-${k}`, title: `${word} Engineer`, company: `${word} Works ${k}`, location: 'Pune, India', description: `Requirements:\nYou will run ${word} rigs with our field crew every day.\n${tBody.repeat(2)}` } }) }); return (await r.json()).id; };
    const review = async (verdict, changes) => { const b = (await tool('get_tuning_brief', { part: 1 })).data; let roles = [...b.roles]; for (let p = 2; p <= b.parts; p++) roles.push(...(await tool('get_tuning_brief', { part: p })).data.roles);
      return { b, roles, saved: (await tool('save_tuning_review', { batch: b.batch, roles: roles.map(r => verdict(r)), changes: changes(roles) })).data }; };
    const cite = (roles, word, n) => roles.filter(r => r.title === `${word} Engineer`).slice(0, n).map(r => ({ id: r.id, quote: `run ${word} rigs` }));
    for (let k = 1; k <= 3; k++) { await addRole('Zorblax', k); await addRole('Quazzle', k); }
    const rv1 = await review(r => ({ id: r.id, right: true }), roles => [{ list: 'computing', op: 'add', word: 'zorblax', kind: 'Backend', evidence: cite(roles, 'Zorblax', 3) }, { list: 'computing', op: 'add', word: 'quazzle', kind: 'Backend', evidence: cite(roles, 'Quazzle', 3) }]);
    await sleep(1100);
    for (let k = 4; k <= 6; k++) await addRole('Zorblax', k); for (let k = 4; k <= 8; k++) await addRole('Quazzle', k);
    const rv2 = await review(r => (/^Quazzle/.test(r.title) ? { id: r.id, right: false, misread: 'computing', quote: 'run Quazzle rigs' } : { id: r.id, right: true }),
      roles => [{ list: 'computing', op: 'add', word: 'zorblax', kind: 'Backend', evidence: cite(roles, 'Zorblax', 3) }, { list: 'computing', op: 'add', word: 'quazzle', kind: 'Backend', evidence: [...cite(roles, 'Quazzle', 2), { id: roles[0].id, quote: 'words that are in no posting' }] }]);
    const tv = (await api(B, '/api/tuning')).data;
    check('tuning: two reviews by the agent: the change 6 roles support is applied; the one that would change 3 more stored roles is kept as a suggestion', rv1.saved?.saved && rv2.saved?.saved && rv2.b.rolesInBatch === 8 && tv.stats.reviews === 2 && tv.stats.applied === 1 && tv.stats.held === 1 && tv.stats.discarded === 1 && tv.suggestions.length === 1 && /quazzle/.test(tv.suggestions[0].what), JSON.stringify([rv2.b.rolesInBatch, tv.stats, rv2.saved?.leftOut, rv2.saved?.keptAsSuggestions]).slice(0, 500));
    await js(`location.hash = '#settings'; return 1;`); await waitFor(`document.querySelector('#tuneStats .fact') && document.querySelector('#tuneSugg details')`, 15000);
    const tc = await js(`const c = document.querySelector('#tuneCard'); c.scrollIntoView({ block: 'start' }); await w(300);
      return { nav: c.dataset.nav, steps: [...c.querySelectorAll('#tuneSeg button')].map(b => b.textContent + (b.classList.contains('on') ? ' (on)' : '')), said: document.querySelector('#tuneSaid').textContent, line: document.querySelector('#tuneLine').textContent, head: document.querySelector('#tuneN').textContent,
        stats: [...c.querySelectorAll('#tuneStats .fact')].map(f => f.querySelector('span').textContent + ': ' + f.querySelector('b').textContent), sugg: document.querySelector('#tuneSugg').textContent.replace(/\\s+/g, ' '), buttons: [...document.querySelectorAll('#tuneSugg button')].map(b => b.textContent), inNav: c.dataset.group === 'ai' /* (merged: the section list became groups; it is in AI and your agent) */ };`);
    check('Settings, Keeping the rules sharp: its own card in the Settings list, the four steps in the app\'s step control (Automatic at first) with one line saying what it does', tc.nav === 'Keeping the rules sharp' && tc.inNav && tc.steps.join('|') === 'Off|Saver|Daily|Automatic (on)' && /about 100 roles worth reviewing have built up: at least once a day, at most four times/.test(tc.said), JSON.stringify(tc).slice(0, 400));
    check('...the state line says it waits because Let Lookout start your agent is off; the head says when the last review was', /Waiting for your agent: Let Lookout start your agent is off/.test(tc.line) && /^Last review \d{1,2} [A-Z][a-z]{2} \d{4} \d\d:\d\d$/.test(tc.head), JSON.stringify([tc.line, tc.head]));
    check('...the numbers so far: reviews run, changes proposed, left out for their quote, kept as suggestions, applied, undone by you', tc.stats.join('|') === 'Reviews run: 2|Changes proposed: 4|Claims left out for their quote: 1|Kept as suggestions: 1|Applied: 1|Undone by you: 0', tc.stats.join('|'));
    check('...a suggestion says what it would change and why it was kept, with Apply and Dismiss', /Title word “quazzle” marks computing work \(Backend\)/.test(tc.sugg) && /more than 2% of/.test(tc.sugg) && /5 roles support it/.test(tc.sugg) && tc.buttons.join() === 'Apply,Dismiss', tc.sugg.slice(0, 300));
    const tr = await js(`const d = document.querySelector('#tuneSugg details'); d.open = true; await w(200); return [...d.querySelectorAll('.alert-row')].map(r => ({ href: r.querySelector('a')?.getAttribute('href') || '', text: r.textContent }));`);
    check('...its supporting roles are one click away, each a link to the role with the words its posting was quoted for', tr.length === 5 && tr.every(r => /^#job:/.test(r.href) && /“run Quazzle rigs”/.test(r.text)), JSON.stringify(tr).slice(0, 300));
    // the change record, filtered to tuning, and Undo from there
    await js(`document.querySelector('#tuneRecord').click(); return 1;`); await waitFor(`/Only the changes tuning reviews made/.test(document.querySelector('#agChList').textContent)`, 10000);
    const tl = await js(`const d = document.querySelector('#agChList details.rec'); const sum = d?.querySelector('summary').textContent.replace(/\\s+/g, ' ') || ''; d.open = true; await w(200); return { sum, n: document.querySelector('#agChN').textContent, roles: d.querySelectorAll('.alert-row').length, plain: document.querySelectorAll('#agChList .list-row').length };`);
    check('What tuning reviews changed: the change record shows only those changes, each marked as from a tuning review, with its 6 supporting roles one click away', /Title word “zorblax” marks computing work \(Backend\)/.test(tl.sum) && /From a tuning review/.test(tl.sum) && /Supported by 6 roles/.test(tl.sum) && tl.roles === 6 && tl.plain === 0 && /1 change from tuning reviews/.test(tl.n), JSON.stringify(tl));
    await js(`document.querySelector('#agChList details.rec [data-undo]').click(); return 1;`); await waitFor(`/Undone/.test(document.querySelector('#agChList details.rec')?.textContent || '') && document.querySelector('#tuneSugg [data-tw="allow"]')`, 10000);
    const tu2 = await js(`return { sugg: document.querySelector('#tuneSugg').textContent.replace(/\\s+/g, ' '), undone: [...document.querySelectorAll('#tuneStats .fact')].map(f => f.textContent).find(t => /Undone by you/.test(t)) || '' };`);
    const tv2 = (await api(B, '/api/tuning')).data;
    check('Undo from the record takes it back, and blocks it: the suggestion says you undid it and offers Allow again; the number of undone changes counts it', /You undid this change/.test(tu2.sugg) && /Allow again/.test(tu2.sugg) && /1$/.test(tu2.undone) && tv2.stats.undone === 1 && tv2.suggestions.some(s => s.state === 'blocked'), JSON.stringify(tu2).slice(0, 300));
    await js(`document.querySelector('#agChList [data-from]').click(); return 1;`); await sleep(800);
    check('...and Show every change lists the whole record again', !/Only the changes tuning reviews made/.test(await js(`return document.querySelector('#agChList').textContent;`)));
    // Dismiss, and the steps
    await js(`[...document.querySelectorAll('#tuneSugg details')].find(d => /quazzle/.test(d.textContent)).querySelector('[data-tw="dismiss"]').click(); return 1;`); await sleep(1200);
    check('Dismiss takes a suggestion away', !/quazzle/.test(await js(`return document.querySelector('#tuneSugg').textContent;`)) && !(await api(B, '/api/tuning')).data.suggestions.some(s => /quazzle/.test(s.what)));
    await js(`document.querySelector('#tuneSeg [data-v="saver"]').click(); return 1;`); await sleep(1200);
    const sv = await js(`return { on: document.querySelector('#tuneSeg .on')?.dataset.v, said: document.querySelector('#tuneSaid').textContent };`);
    await js(`document.querySelector('#tuneSeg [data-v="off"]').click(); return 1;`); await sleep(1200);
    const off = await js(`return document.querySelector('#tuneLine').textContent;`);
    check('a step is chosen with one click, saved, and its line follows: Saver, then Off', sv.on === 'saver' && /only when about 100 roles worth reviewing have built up, never more than once a day/.test(sv.said) && (await api(B, '/api/tuning')).data.step === 'off' && /Off\. No review runs\./.test(off), JSON.stringify([sv, off]));
    await api(B, '/api/tuning/step', { step: 'auto' });
  }

  // ---------------------------------------------------------------- the résumé is read on this computer only (R-4.4)
  const CV_TEXT = ['Zephyrine Quillon', 'Backend Developer', 'zephyrine.quillon@example.com | +1 415 555 0142 | github.com/zquillon | tidecount.example.app', '',
    'EXPERIENCE', 'Software Engineer, Marrowind Systems', 'June 2023 - Present', '• Built a billing service in Go and PostgreSQL used by four teams.', '',
    'PROJECTS', 'Tidecount | tidecount.example.app', '• An offline tide table written in Rust, with home screen widgets.', '',
    'EDUCATION', 'B.Tech in Computer Science, Example Institute of Technology, 2019 - 2023', '',
    'SKILLS', 'Go, PostgreSQL, Docker'].join('\n');
  const paste = t => js(`document.querySelector('#cvText').value = ${JSON.stringify(t)}; document.querySelector('#cvDlg').showModal(); document.querySelector('#cvDlg').close('ok'); return 1;`);
  const PROFILE_BACK = { name: 'Test Person', phone: '', skills: ['Python', 'SQL', 'Docker', 'TypeScript', 'React', 'Git'], yearsExp: 0, strictFit: true, experience: ['Software Engineering Intern, Quillfeather Labs (2025): built a Python service loading 2 million rows a day into PostgreSQL'], education: [], projects: [], portfolio: '', github: '', otherLinks: [], headline: '', resumeSkills: [], manualSkills: [], resume: null };
  await api(B, '/api/settings', { geminiKey: 'AIzaMadeUpTestKey_0123456789abcdef' }); // a key changes nothing here
  await js(`location.hash = '#settings'; return 1;`); await waitFor(`document.querySelector('#cvDrop') && document.querySelector('#profileForm').name.value === 'Test Person'`, 15000); await sleep(600);
  check('the résumé box says plainly that the résumé is read on this computer and not sent anywhere', await js(`return /It is read on this computer and not sent anywhere\\./.test(document.querySelector('#cvDrop').textContent) && !/AI/.test(document.querySelector('#cvDrop').textContent);`));
  check('there is no AI reading of résumés in the window: no notice or control under the box, no switch in Settings, AI', await js(`return !document.querySelector('#cvAi') && !document.querySelector('#aiResumeOk') && !/Read résumés with AI/.test(document.body.textContent);`));
  await js(`window.__rc = []; const of = window.fetch; window.fetch = (u, o) => { if (/\\/api\\/resume\\/check/.test(String(u))) window.__rc.push(String(u)); return of(u, o); }; return 1;`);
  // a skill from the last résumé (Docker), one from LinkedIn (React) and one accepted from a scan (Git): only the résumé's own goes
  await api(B, '/api/settings', { profile: { ...(await api(B, '/api/meta')).data.settings.profile, skills: ['Python', 'React', 'Git'], manualSkills: [], linkedinSkills: ['React'], resumeSkills: ['Python'], resume: { file: 'old.pdf', at: new Date(Date.now() - 864e5).toISOString(), chars: 900 } } });
  await js(`location.reload(); return 1;`).catch(() => { }); await sleep(1500); await waitFor(`document.querySelector('#cvDrop') && document.querySelector('#profileForm').name.value === 'Test Person'`, 15000); await sleep(800);
  await js(`window.__rc = []; const of = window.fetch; window.fetch = (u, o) => { if (/\\/api\\/resume\\/check/.test(String(u))) window.__rc.push(String(u)); return of(u, o); }; return 1;`);
  await paste(CV_TEXT);
  const cvDone = await waitFor(`/^Found .+ Saved to this profile; check it over below\\.$/.test(document.querySelector('#cvMsg').textContent.trim())`, 15000); await sleep(500);
  const cvf = await js(`const f = document.querySelector('#profileForm'); return { msg: document.querySelector('#cvMsg').textContent.trim(), projects: f.projects.value, education: f.education.value, rc: window.__rc.length };`);
  { const sk = (await api(B, '/api/meta')).data.settings.profile.skills;
    check('a new résumé replaces only the skills the last résumé gave: those from LinkedIn or accepted from a scan stay', sk.includes('React') && sk.includes('Git') && !sk.includes('Python') && sk.includes('Go'), JSON.stringify(sk)); }
  { // the phone number on a résumé fills the empty Phone field and is saved (until 2026-12-23 the window had no such field, so no CV or form could carry it)
    const ph = await js(`return document.querySelector('#profileForm').phone.value;`); const kept = (await api(B, '/api/meta')).data.settings.profile.phone;
    check('after an import the empty Phone field has the résumé\'s number, and the profile keeps it', ph === '+1 415 555 0142' && kept === ph, JSON.stringify({ ph, kept })); }
  { // R-4.4-11: one "What Lookout read" list with sources; what you had changed stays and the résumé's value is offered
    const rb = await js(`await w(800); const b = document.querySelector('#cvRead'); return { shown: !b.hidden, text: b.textContent, rows: b.querySelectorAll('.set-rule').length, sugg: b.querySelectorAll('[data-sugg]').length, kinds: document.querySelector('#cvKinds')?.textContent || '', exp: document.querySelector('#profileForm').experience.value, yf: document.querySelector('#yearsFrom').textContent };`);
    check('after an import, "What Lookout read from your résumé" lists each value with where it came from, and what was not found', rb.shown && /What Lookout read from your résumé/.test(rb.text) && /Read: name/.test(rb.text) && /Graduation year/.test(rb.text) && rb.rows >= 5 && /Kinds of work/.test(rb.kinds) && /a label only/.test(rb.kinds), JSON.stringify(rb).slice(0, 400));
    check('...the experience you had typed stays, and the new résumé\'s job is offered with Add, never written over it', /Quillfeather Labs/.test(rb.exp) && rb.sugg >= 1 && /Your new résumé also suggests/.test(rb.text), JSON.stringify({ exp: rb.exp, sugg: rb.sugg }));
    check('...and Profile says which jobs the years of work are counted from, each with its own switch', /Counted from|No job is counted/.test(rb.yf) && await js(`return document.querySelectorAll('#yearsFrom [data-count]').length >= 1;`), rb.yf.slice(0, 200));
    // the typed years (0) and the years read: one fact, with the offer right under the field, in one line, and not twice
    const yu = await js(`const u = document.querySelector('#yearsUse'); return { shown: !u.hidden, text: u.textContent, inField: !!u.closest('label')?.querySelector('input[name="yearsExp"]'), twice: /Years of work/.test(document.querySelector('#cvRead [data-sugg]')?.closest('.set-rule')?.textContent || '') || [...document.querySelectorAll('#cvRead .set-rule')].some(r => /^Years of work/.test(r.textContent) && r.querySelector('[data-sugg]')), lines: Math.round(u.getBoundingClientRect().height / parseFloat(getComputedStyle(u).lineHeight || '16')) };`);
    const yn = (/Use (\d+(?:\.\d)?)/.exec(yu.text || '') || [])[1];
    if (yn) await js(`document.querySelector('#yearsUseBtn').click(); return 1;`);
    const yAfter = await js(`return { v: document.querySelector('#profileForm').yearsExp.value, hidden: document.querySelector('#yearsUse').hidden };`);
    check('Years of experience says 0 while the résumé reads more: the offer sits right under the field in one line ("Use N"), not also in the list, and Use fills the field', yu.shown && yu.inField && !yu.twice && yu.lines <= 1 && yn && yAfter.v === yn && yAfter.hidden, JSON.stringify({ yu, yAfter })); }
  check('a pasted résumé fills the profile by the rules at once and is saved; nothing else is asked for', cvDone && /Tidecount/.test(cvf.projects) && /Example Institute of Technology/.test(cvf.education) && cvf.rc === 0 && /Tidecount/.test(JSON.stringify((await api(B, '/api/meta')).data.settings.profile.projects)), JSON.stringify(cvf));
  await api(B, '/api/settings', { geminiKey: '', profile: PROFILE_BACK });
  await js(`location.reload(); return 1;`); await sleep(1500);

  // Part 4 (2026-12-11): a line saved from an older reading is offered in its corrected form after the next
  // import; education as entries; one kind of picker in Profile
  { const MERGED = 'B.Tech in Information Technology, Northwind Institute of Technology, 2019–2027, 3.41/4';
    await api(B, '/api/settings', { profile: { ...PROFILE_BACK, education: [MERGED] } });
    await js(`location.hash = '#settings'; location.reload(); return 1;`); await waitFor(`document.querySelector('#cvDrop') && document.querySelector('#eduList .ent')`, 15000); await sleep(600);
    const e0 = await js(`return { rows: document.querySelectorAll('#eduList .ent').length, sum: document.querySelector('#eduList .ent summary')?.textContent || '', ta: document.querySelector('#profileForm').education.hidden };`);
    check('Profile: Education is a list of entries, one compact row each (the text line kept in a hidden box)', e0.rows === 1 && /Bachelor/.test(e0.sum) && /2019–2027/.test(e0.sum) && e0.ta === true, JSON.stringify(e0));
    const EDU_CV = ['Asha Example', 'asha@example.com', '', 'EDUCATION', 'Degree\tInstitute / Board\tYear\tCGPA / %', 'B.Tech in Information Technology\tNorthwind Institute of Technology\t2023 - 2027\t3.41/4', 'Class XII\tCBSE\t2021 - 2023\t81.60%', 'Class X\tCISCE\t2021\t92.17%', '', 'SKILLS', 'Python, SQL'].join('\n');
    await paste(EDU_CV); await waitFor(`/^Found /.test(document.querySelector('#cvMsg').textContent.trim())`, 15000); await sleep(700);
    const rb2 = await js(`const b = document.querySelector('#cvRead'); return { text: b.textContent.replace(/\\s+/g, ' '), uses: [...b.querySelectorAll('[data-sugg]')].map(x => x.textContent) };`);
    check('after the next import, the wrongly merged line is offered corrected, in its place ("read again", "In place of"), and the school rows are offered each on their own', /Education, read again/.test(rb2.text) && /In place of: B\.Tech in Information Technology, Northwind Institute of Technology, 2019–2027/.test(rb2.text) && /Class XII, CBSE, 2021–2023/.test(rb2.text) && /Class X, CISCE, 2021/.test(rb2.text) && rb2.uses.includes('Use'), rb2.text.slice(0, 600));
    await js(`const b = [...document.querySelectorAll('#cvRead [data-sugg]')].find(x => /read again/.test(x.closest('.set-rule')?.textContent || '')); b.click(); return 1;`); await sleep(1200);
    const e1 = (await api(B, '/api/meta')).data.settings.profile.education;
    check('...Use puts the corrected line in place of the old one (2023–2027), not beside it', e1.length === 1 && e1[0] === 'B.Tech in Information Technology, Northwind Institute of Technology, 2023–2027, 3.41/4', JSON.stringify(e1));
    // the entry editor: add a master's, fill it in, save
    await js(`location.reload(); return 1;`); await waitFor(`document.querySelector('#eduList .ent')`, 15000); await sleep(500);
    await js(`document.querySelector('#eduAdd').click(); await w(300); const d = document.querySelector('#eduList details[open]'); const set = (k, v) => { const i = d.querySelector('[data-ef="' + k + '"]'); i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); };
      set('level', 'Master'); await w(150); const d2 = document.querySelector('#eduList details[open]'); const set2 = (k, v) => { const i = d2.querySelector('[data-ef="' + k + '"]'); if (i.type === 'checkbox') i.checked = v; else i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); };
      set2('subject', 'Data Science'); await w(100); const d3 = () => document.querySelector('#eduList details[open]'); const set3 = (k, v) => { const i = d3().querySelector('[data-ef="' + k + '"]'); if (i.type === 'checkbox') i.checked = v; else i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); };
      set3('school', 'Example University'); await w(100); set3('start', '2027'); await w(100); set3('end', '2029'); await w(100); set3('inProgress', true); await w(100); return 1;`);
    const ed = await js(`return { rows: [...document.querySelectorAll('#eduList .ent summary')].map(s => s.textContent.trim()), line: document.querySelector('#profileForm').education.value, levels: [...(document.querySelector('#eduList [data-ef="level"]')?.options || [])].map(o => o.textContent) };`);
    check('Add education: a new row opens with Level (School (Class X), School (Class XII), Diploma, Bachelor, Master, PhD, Other), Subject, School or board, years, Grade and Still studying; it goes first (newest) and its line follows', ed.levels.join('|') === 'School (Class X)|School (Class XII)|Diploma|Bachelor|Master|PhD|Other' && /^Master · Data Science · Example University · 2027–2029, studying/.test(ed.rows[0]) && ed.line.split('\n')[0] === "Master's in Data Science, Example University, 2027–2029", JSON.stringify(ed));
    // the pickers
    const pk = await js(`const f = document.querySelector('#profileForm'); return { cz: f.querySelector('#citizenSel')?.tagName, czFirst: document.querySelector('#citizenSel')?.options[0]?.textContent, commas: /separated by commas/.test(f.textContent), datalist: !!f.querySelector('datalist, input[list]') };`);
    check('Profile: My citizenship is the same dropdown as the country ("Not stated" first); no "separated by commas" and no text box with a suggestion list', pk.cz === 'SELECT' && pk.czFirst === 'Not stated' && !pk.commas && !pk.datalist, JSON.stringify(pk));
    await js(`const pickV = (id, v) => { const s = document.querySelector(id); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); };
      pickV('#citizenSel', 'India'); await w(100); pickV('#mayWorkAdd', 'Germany'); await w(100); pickV('#mayWorkAdd', 'Singapore'); await w(100); pickV('#sponsorAdd', 'United States'); await w(100); pickV('#sponsorAdd', 'Every other country'); await w(100); pickV('#langAdd', 'English'); await w(100); pickV('#langAdd', 'Hindi'); await w(100); pickV('#langAdd', '__other'); await w(100);
      document.querySelector('#langOther').value = 'Konkani'; document.querySelector('#langOtherAdd').click(); await w(100);
      document.querySelector('#mayWorkChips [data-pick-rm][data-v="Singapore"]').click(); await w(100); return 1;`);
    const chips = await js(`return { may: [...document.querySelectorAll('#mayWorkChips .chip .v')].map(x => x.textContent), langs: [...document.querySelectorAll('#langChips .chip .v')].map(x => x.textContent), need: [...document.querySelectorAll('#sponsorChips .chip .v')].map(x => x.textContent), more: [...document.querySelector('#sponsorAdd').options].slice(1).map(o => o.textContent), says: document.querySelector('#worksSay').textContent };`);
    check('Countries I may also work in and Languages I work in: chips, each removable, added from a dropdown ("Other…" types one)', chips.may.join() === 'Germany' && chips.langs.join() === 'English,Hindi,Konkani', JSON.stringify(chips));
    check('Countries where I need visa sponsorship: the same chips, with "Every other country" as one pick; after it only countries I may work in are offered, and one sentence says what forms are told', chips.need.join() === 'United States,Every other country' && chips.more.includes('Germany') && chips.more.includes('India') && !chips.more.includes('Every other country') && !chips.more.includes('France') && chips.says === 'On application forms, Lookout answers that you may work in Germany and India, and need sponsorship in the United States and every other country.', JSON.stringify([chips.need, chips.more, chips.says]));
    await js(`document.querySelector('#profileForm').requestSubmit(); return 1;`); await sleep(1500);
    const saved = (await api(B, '/api/meta')).data.settings.profile;
    check('...saved as before: the same lists the rules read (citizenship, may also work in, languages), and the education entries with their lines and ids', saved.citizenship.join() === 'India' && saved.mayWorkIn.join() === 'Germany' && saved.needsSponsorIn.join() === 'Every other country,United States' && saved.languages.join() === 'English,Hindi,Konkani' && saved.education[0] === "Master's in Data Science, Example University, 2027–2029" && saved.entries.education[0].level === 'Master' && saved.entries.education[0].inProgress === true && saved.entries.education.length === 2, JSON.stringify({ c: saved.citizenship, m: saved.mayWorkIn, l: saved.languages, e: saved.education }));
    await api(B, '/api/settings', { profile: { ...PROFILE_BACK, citizenship: [], mayWorkIn: [], needsSponsorIn: [], languages: [] } }); await js(`location.reload(); return 1;`); await sleep(1500); }

  // Gemini: with no agent connected and a key; the stand-in for Google Search (tests/fake-gemini.mjs)
  await api(B, '/api/connect/disconnect', {}); await api(B, '/api/settings', { geminiKey: 'AIzaMadeUpTestKey_0123456789abcdef' });
  await js(`location.hash = '#company:Pebblejar%20AI'; return 1;`); await waitFor(`document.querySelector('#rep [data-rep-look]')`, 15000);
  check('with a Gemini key and no agent: "Gemini will do this, with Google Search", needing a paid key, using some of today\'s AI limit', await js(`return /Gemini will do this, with Google Search \\(needs a paid key: Google Search is not on Gemini's free tier\\)\\. It uses some of today's AI limit\\./.test(document.querySelector('#rep').textContent);`));
  await js(`document.querySelector('#rep [data-rep-look]').click(); return 1;`);
  check('...Looking up: Gemini is searching the web, and Lookout is reading Hacker News and news', await waitFor(`/Looking up Pebblejar AI\\. Gemini is searching the web, and Lookout is reading Hacker News and news\\. This can take a minute\\./.test(document.querySelector('#rep')?.textContent || '')`, 8000));
  check('...then the results, labelled "Written by AI, so check it." and by Gemini with Google Search, with the pages Google\'s search used', await waitFor(`/Written by AI, so check it\\./.test(document.querySelector('#rep')?.textContent || '')`, 15000) && await js(`const t = document.querySelector('#rep').textContent; return /Written by Gemini with Google Search on /.test(t) && /grounding\\.example/.test(t) && /Older than two years/.test(t);`), await js(`return document.querySelector('#rep')?.textContent.slice(0, 300);`));
  const peb = roleOf('Pebblejar AI'); await openRep(peb.id, peb.company);
  check('...and in its roles, tagged "Written by AI"', (await js(REP)).tag === 'Written by AI');
  await js(`location.hash = '#company:Saffron%20Stack'; return 1;`); await waitFor(`document.querySelector('#rep [data-rep-look]')`, 15000);
  await js(`document.querySelector('#rep [data-rep-look]').click(); return 1;`);
  check('a key Google refuses to search with: "a free key cannot search the web", with Google\'s own words and no button', await waitFor(`/Your Gemini key is a free one, and a free key cannot search the web/.test(document.querySelector('#rep')?.textContent || '')`, 15000) && await js(`const r = document.querySelector('#rep'); return /limit: 0/.test(r.textContent) && !r.querySelector('[data-rep-look]') && r.querySelector('.rep-line a[data-to="aiForm"]')?.textContent === 'Use a paid key or connect your own agent';`));
  await openRep(saff.id, saff.company);
  check('...the same in a role', (await js(REP)).sum === 'A free Gemini key cannot search the web');
  await api(B, '/api/settings', { geminiKey: '' });
  await openRep(mar.id, mar.company); const rno = await js(REP);
  check('with no AI at all: "needs AI", linked to Settings, AI, and the hiring history and search links still there', rno.sum === 'Needs AI' && /Looking up a company's reputation needs AI\. Connect a Gemini key or your own agent in Settings → AI\./.test(rno.text) && !rno.look && rno.links.length === 6 && /Open roles: \d+ now/.test(rno.text), rno.text.slice(0, 200));
  await js(`location.hash = '#settings'; return 1;`); await waitFor(`document.querySelector('#cvDrop')`, 10000); await sleep(800);
  await paste(CV_TEXT); await waitFor(`/^Found /.test(document.querySelector('#cvMsg').textContent)`, 15000); await sleep(500);
  const rx = await js(`return { msg: document.querySelector('#cvMsg').textContent.trim() };`);
  check('with no AI at all, a résumé read shows only what the rules found, as before: nothing about AI', /^Found \d+ technical skills?.*Saved to this profile; check it over below\.$/.test(rx.msg) && !/AI/.test(rx.msg), JSON.stringify(rx));
  await api(B, '/api/settings', { profile: PROFILE_BACK }); await js(`location.hash = '#jobs'; location.reload(); return 1;`); await sleep(1500);
  await br.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await js(`location.hash = '#company:Tidewater%20Robotics'; return 1;`); await waitFor(`document.querySelector('#rep .rep-cols')`, 15000); await sleep(800);
  check('phone: the company page fits the screen', await js(`return document.documentElement.scrollWidth <= innerWidth + 1 && document.querySelector('#coPage').scrollWidth <= document.querySelector('#coPage').clientWidth + 1;`), await js(`return document.documentElement.scrollWidth + ' / ' + document.querySelector('#coPage').scrollWidth + ' vs ' + innerWidth;`));
  await br.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await js(`location.hash = '#jobs'; return 1;`); await sleep(800);

  // first-run tour: shows once, six steps, each on its own screen, and does not come back
  await br.send('Emulation.clearDeviceMetricsOverride').catch(() => { });
  await js(`sessionStorage.setItem('showTour', '1'); localStorage.removeItem('lk2.tour'); location.hash = '#jobs'; location.reload(); return 1;`); await sleep(1500);
  check('a first visit starts the tour', await waitFor(`document.querySelector('#tour') && !document.querySelector('#tour').hidden`, 10000) && await js(`return document.querySelector('#tourStep').textContent === '1 of 6' && getComputedStyle(document.querySelector('#tourBack')).display === 'none' && getComputedStyle(document.querySelector('#tourNext')).display !== 'none';`), await js(`return document.querySelector('#tourStep')?.textContent + ' ' + document.querySelector('#tourTitle')?.textContent;`));
  const walked = await js(`const seen = []; for (let i = 0; i < 5; i++) { document.querySelector('#tourNext').click(); await w(700); seen.push(location.hash + ' ' + document.querySelector('#tourStep').textContent); } return seen.join(' | ');`);
  check('Next walks through Jobs, For you, Signals, Pipeline and Settings', walked === '#jobs 2 of 6 | #foryou 3 of 6 | #signals 4 of 6 | #pipeline 5 of 6 | #settings 6 of 6', walked);
  check('the screen it is on is marked in the sidebar', await js(`return document.querySelector('.nav a.tour-on')?.dataset.view === 'settings' && document.querySelector('#tourNext').textContent === 'Open the guide';`));
  await js(`document.querySelector('#tourNext').click(); return 1;`); await sleep(900);
  check('the last step closes it and opens the guide', await js(`const top = document.querySelector('#guideCard').getBoundingClientRect().top - document.querySelector('#setScroll').getBoundingClientRect().top; return document.querySelector('#tour').hidden && !document.querySelector('.tour-on') && location.hash === '#settings' && Math.abs(top) < 80;`));
  await js(`location.reload(); return 1;`); await sleep(2500);
  check('it does not come back on the next visit', await waitFor(`document.querySelector('#setTabs button')`, 10000) && await js(`return document.querySelector('#tour').hidden && localStorage.getItem('lk2.tour') === 'true';`));
  await js(`document.querySelector('#tourAgain').click(); return 1;`); await sleep(400);
  check('"Take the tour again" in the guide restarts it; Skip ends it', await js(`const on = !document.querySelector('#tour').hidden && document.querySelector('#tourStep').textContent === '1 of 6'; document.querySelector('#tourSkip').click(); return on && document.querySelector('#tour').hidden;`));
  await js(`sessionStorage.removeItem('showTour'); location.hash = '#jobs'; return 1;`); await sleep(1200);
  // phone width
  await br.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await js(`location.hash = '#signals'; return 1;`); await sleep(2000);
  check('phone: Signals fits the screen', await js(`return document.documentElement.scrollWidth <= innerWidth + 1;`), await js(`return document.documentElement.scrollWidth + ' vs ' + innerWidth;`));
  await js(`location.hash = '#jobs'; return 1;`); await sleep(1500);
  check('phone: the list fits the screen', await js(`return document.documentElement.scrollWidth <= innerWidth + 1;`));
  await js(`location.hash = '#job:${ids.rich}'; return 1;`); await waitFor(`document.querySelector('#detail .d-actions #dPrompt')`, 15000); await sleep(1500);
  check('phone: a role’s buttons, AI prompt included, fit the bar with no label cut off', await js(`const a = document.querySelector('.d-actions').getBoundingClientRect(); return [...document.querySelectorAll('.d-actions > .btn, .d-actions > .icon-btn')].every(b => { const r = b.getBoundingClientRect(); return r.left >= a.left - 1 && r.right <= a.right + 1 && b.scrollWidth <= b.clientWidth + 1; }) && a.width <= innerWidth + 1;`), await js(`const a = document.querySelector('.d-actions').getBoundingClientRect(); return [...document.querySelectorAll('.d-actions > .btn')].map(b => b.id + ' ' + Math.round(b.getBoundingClientRect().right - a.left) + '/' + Math.round(a.width)).join(', ');`));

  // ---------------------------------------------------------------- polish pass: size, font, appearance for the extension, help-text gap
  await br.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await js(`location.hash = '#settings'; return 1;`); await waitFor(`document.querySelector('#sizeSeg')`, 10000); await sleep(800);
  // (was the Appearance card's width: the cards now fill the window, so their width no longer grows with the zoom; the
  // width of its Size control, drawn at its own size, does)
  await openGroup('app');
  const wideOf = `return Math.round(document.querySelector('#sizeSeg').getBoundingClientRect().width);`;
  const w100 = await js(wideOf);
  await js(`document.querySelector('#sizeSeg [data-step="1"]').click(); return 1;`); await sleep(400);
  const big = await js(`return { pct: document.querySelector('#sizePct').textContent, saved: localStorage.getItem('lk2.size'), zoom: getComputedStyle(document.documentElement).zoom };`);
  const w110 = await js(wideOf);
  check('Size: Larger zooms the page one step and says so', big.pct === '110%' && big.saved === '110' && Math.abs(+big.zoom - 1.1) < .01 && w110 > w100 * 1.05, `${JSON.stringify(big)}, card ${w100} -> ${w110} px`);
  check('Size: the full-height shell still fills the window when zoomed', await js(`return Math.abs(document.querySelector('.shell').getBoundingClientRect().height - innerHeight) <= 2;`), await js(`return document.querySelector('.shell').getBoundingClientRect().height + ' vs ' + innerHeight;`));
  await js(`location.reload(); return 1;`); await sleep(2500); await waitFor(`document.querySelector('#sizePct')`, 10000);
  check('Size: remembered after a reload', await js(`return document.querySelector('#sizePct').textContent === '110%' && document.documentElement.dataset.size === '110';`), await js(`return document.querySelector('#sizePct').textContent;`));
  await js(`localStorage.setItem('lk2.size', '150'); location.reload(); return 1;`); await sleep(2500); await waitFor(`document.querySelector('#sizePct')`, 10000);
  check('Size: at 150% the width rules move with the zoom (the narrow sidebar of a 960 px window)', await js(`return getComputedStyle(document.querySelector('.nav a span')).display === 'none';`));
  await js(`document.querySelector('#sizeSeg [data-step="0"]').click(); return 1;`); await sleep(400);
  check('Size: Default goes back to 100% and forgets the setting', await js(`return document.querySelector('#sizePct').textContent === '100%' && JSON.parse(localStorage.getItem('lk2.size')) === null && !document.documentElement.dataset.size && getComputedStyle(document.querySelector('.nav a span')).display !== 'none';`));
  const fontOf = sel => `return getComputedStyle(document.querySelector('${sel}')).fontFamily;`;
  const serifBefore = await js(fontOf('.bar h1'));
  await js(`document.querySelector('#fontSeg [data-v="sans"]').click(); return 1;`); await sleep(300);
  const sansTitle = await js(fontOf('.bar h1'));
  check('Font: All sans puts titles in the sans; the name beside the mark keeps its serif', /Iowan|Palatino/.test(serifBefore) && /Segoe|system-ui/.test(sansTitle) && /Iowan|Palatino/.test(await js(fontOf('.brand span'))), `${serifBefore.slice(0, 20)} -> ${sansTitle.slice(0, 20)}`);
  await js(`document.querySelector('#fontSeg [data-v="mono"]').click(); return 1;`); await sleep(300);
  await js(`location.reload(); return 1;`); await sleep(2500); await waitFor(`document.querySelector('#fontSeg')`, 10000);
  check('Font: the choice is remembered and applied before the page draws', await js(`return document.documentElement.dataset.font === 'mono' && document.querySelector('#fontSeg [data-v="mono"]').classList.contains('on') && /Cascadia|monospace|Consolas/.test(getComputedStyle(document.querySelector('.nav em')).fontFamily);`));
  await js(`document.querySelector('#fontSeg [data-v="classic"]').click(); return 1;`); await sleep(300);
  check('Font: Classic clears it', await js(`return !document.documentElement.dataset.font && JSON.parse(localStorage.getItem('lk2.font')) === null;`));
  // the look reaches the scanner, and a paired extension gets it
  await js(`document.querySelector('#themePick [data-v="dark"]').click(); return 1;`); await sleep(1200);
  const look = (await api(B, '/api/appearance')).data.appearance;
  check('Appearance: the page tells the scanner its look', look?.theme === 'dark' && look.shown === 'dark' && look.bg === '#121712' && look.font === 'classic', JSON.stringify(look));
  const helloPaired = await (await fetch(B + '/api/ext/hello', { headers: { authorization: 'Bearer ' + (await api(B, '/api/access')).data.extKey } })).json();
  const helloOpen = await (await fetch(B + '/api/ext/hello')).json();
  check('Appearance: /api/ext/hello gives it to the paired extension only', helloPaired.appearance?.theme === 'dark' && !('appearance' in helloOpen), JSON.stringify(helloPaired.appearance));
  const lookBad = await fetch(B + '/api/appearance', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: JSON.stringify({ theme: 'light' }) });
  const lookOdd = await api(B, '/api/appearance', { theme: '<b>', bg: 'red', font: 'comic', accent: '#12345' });
  check('Appearance: another website cannot set it, and odd values are dropped', lookBad.status === 403 && lookOdd.data.appearance.theme === 'system' && lookOdd.data.appearance.bg === null && lookOdd.data.appearance.font === 'classic' && lookOdd.data.appearance.accent === null);
  await js(`document.querySelector('#themePick [data-v="system"]').click(); return 1;`); await sleep(600);
  // help text under a field in the Filters panel keeps a clear gap below the field
  await js(`location.hash = '#jobs'; return 1;`); await sleep(1200);
  await js(`document.querySelector('#openFilters').click(); return 1;`); await sleep(600);
  await js(`document.querySelectorAll('#sheetBody details').forEach(d => d.open = true); return 1;`); await sleep(400);
  const gap = await js(`const help = document.querySelector('#sheetBody .field-help'); const ex = document.querySelector('#exQ'), inQ = document.querySelector('#inQ'); const lab = ex.closest('label'); const rg = document.createRange(); rg.selectNodeContents(help.firstChild); const top = rg.getClientRects()[0].top; const rg2 = document.createRange(); rg2.selectNodeContents(lab.firstChild); return { help: +(top - ex.getBoundingClientRect().bottom).toFixed(1), label: +(rg2.getClientRects()[0].top - inQ.getBoundingClientRect().bottom).toFixed(1) };`);
  check('Filters: the help under "Hide roles mentioning" and the label under the first box sit 6 px or more below their fields', gap.help >= 6 && gap.label >= 6, JSON.stringify(gap));
  await js(`document.querySelector('#sheet .icon-btn, #closeSheet')?.click(); return 1;`); await sleep(300);
  // ---------------------------------------------------------------- rule book phase 2: what a role is, "not stated", "Not computing work"
  {
    const extKey2 = (await api(B, '/api/access')).data.extKey;
    const ext2 = async (p, body) => { const r = await fetch(B + p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + extKey2 }, body: JSON.stringify(body) }); return { status: r.status, data: await r.json().catch(() => ({})) }; };
    const desc = 'About the role\nYou will gather requirements from teams across the company, write them down clearly, and follow each change from the first meeting to the day it goes live. You will run workshops and keep notes everyone can read.\nWhat we look for\n• An interest in how money moves\n• Clear writing and a habit of asking questions\n• Comfortable with spreadsheets and slides';
    const saved = await ext2('/api/ext/save', { page: { url: 'https://jobs.example/ledgerline/ba-1', title: 'Business Analyst', company: 'Ledgerline Analytics', location: 'Pune, India', description: desc } });
    const baId = saved.data.id;
    const baRow = (await api(B, '/api/jobs')).data.jobs.find(j => j.id === baId);
    check('phase 2: a plain Business Analyst is kept, computing "not sure" (cs null), guessed Data Analytics (D8, R-4.2-11)', saved.status === 200 && baRow?.cs === null && baRow.specialty === 'Data Analytics' && baRow.field === 'Computing' && /^Not sure this is computing work/.test(baRow.csWhy || ''), JSON.stringify([saved.status, baRow?.cs, baRow?.specialty, baRow?.csWhy]));
    check('phase 2: its work mode and level are "Not stated", never a guessed On-site or Mid (D20)', baRow?.workMode === 'Not stated' && baRow.level === 'Not stated', `${baRow?.workMode} | ${baRow?.level}`);
    await api(B, '/api/settings', { profile: { name: 'Test Person', skills: ['Python', 'SQL', 'Docker', 'TypeScript', 'React', 'Git'], yearsExp: 0, country: 'India' } });
    await js(`location.reload(); return 1;`); await sleep(2500);
    await js(`location.hash = '#job:${baId}'; return 1;`); await waitFor(`document.querySelector('#detail .d-head')`, 15000); await sleep(900);
    const facts = await js(`return Object.fromEntries([...document.querySelectorAll('#detail .fact')].map(f => [f.children[0].textContent, f.children[1].textContent]));`);
    check('phase 2 (role window): the kind reads "Data Analytics (not sure)", with the reason in the outcome card', facts.Role === 'Data Analytics (not sure)' && await js(`return /Close call|Not settled/.test(document.querySelector('#detail .matchcard')?.textContent || '') && /Not sure this is computing work/.test(document.querySelector('#detail .matchcard').textContent);`), JSON.stringify(facts));
    check('phase 2 (role window): "Work mode: Not stated" and "level not stated" are shown, not guessed', facts['Work mode'] === 'Not stated' && /level not stated/.test(facts.Type || ''), JSON.stringify(facts));
    check('phase 2 (role window): one "Not computing work" action beside the kind\'s reason', await js(`return document.querySelectorAll('#detail #dNotCs').length === 1 && document.querySelector('#dNotCs').textContent === 'Not computing work' && document.querySelector('#detail .kind-why').contains(document.querySelector('#dNotCs')) && (document.querySelector('#detail').textContent.match(/Not sure this is computing work/g) || []).length === 1;`));
    await js(`document.querySelector('#dNotCs').click(); return 1;`); await sleep(1500);
    check('phase 2 (D10): "Not computing work" sets the role aside for this person, saying so, with Undo in the message', await js(`return /Set aside/.test(document.querySelector('#detail .matchcard')?.textContent || '') && /You marked this as not computing work/.test(document.querySelector('#detail .matchcard').textContent) && document.querySelector('#dNotCs').textContent === 'Undo' && [...document.querySelectorAll('#toasts .toast')].some(t => /Marked not computing work/.test(t.textContent));`), await js(`return document.querySelector('#detail .matchcard')?.innerText.slice(0, 160);`));
    const prof = (await api(B, '/api/meta')).data.settings.profile;
    check('phase 2 (D10): the mark is saved on the profile with the title and company', (prof.notComputing || []).some(x => x.id === baId && x.title === 'Business Analyst' && x.company === 'Ledgerline Analytics'), JSON.stringify(prof.notComputing));
    await js(`location.hash = '#settings'; return 1;`); await waitFor(`document.querySelector('#notCsList [data-notcs-undo]')`, 15000); await sleep(400);
    check('phase 2 (D10): Settings lists every role marked "Not computing work", each with its own undo', await js(`const c = document.querySelector('#notCsCard'); return !!c && /Marked not computing work/.test(c.querySelector('h3').textContent) && c.querySelectorAll('[data-notcs-undo]').length === 1 && /Business Analyst · Ledgerline Analytics/.test(c.textContent);`));
    await js(`document.querySelector('#notCsList [data-notcs-undo]').click(); return 1;`); await sleep(1500);
    check('phase 2 (D10): undoing it there takes it off the list and off the profile', await js(`return /None/.test(document.querySelector('#notCsList').textContent);`) && !((await api(B, '/api/meta')).data.settings.profile.notComputing || []).length);
    // three marks on roles of one title pattern are logged as a vocabulary suggestion
    const more = [];
    for (const k of [2, 3]) { const r = await ext2('/api/ext/save', { page: { url: `https://jobs.example/ledgerline/ba-${k}`, title: 'Senior Business Analyst', company: `Ledger Co ${k}`, location: 'Pune, India', description: desc } }); more.push(r.data.id); }
    for (const id of [baId, ...more]) await api(B, '/api/notcs', { id, on: true });
    await sleep(300); const logs = server.log();
    check('phase 2 (D10): after the same mark on three roles of one title pattern, a vocabulary suggestion is logged', /vocabulary suggestion: 3 roles titled like "business analyst"/.test(logs), logs.slice(-300));
    for (const id of [baId, ...more]) await api(B, '/api/notcs', { id, on: false });
    // the filters: "include roles that don't say" switches, on by default, and the renamed field
    await js(`location.hash = '#jobs'; return 1;`); await sleep(1200);
    await js(`document.querySelector('#chips #clearAll')?.click(); await w(400); document.querySelector('#openFilters').click(); await w(500); document.querySelectorAll('#sheetBody details').forEach(d => d.open = true); return 1;`); await sleep(900);
    check('phase 2 (filters): Experience has "Include roles that don\'t say their level" and Work mode "Include roles that don\'t say", both on by default (R-4.1-10, R-4.1-14)', await js(`const a = document.querySelector('#sheetBody input[data-bool="stageUnknown"]'), b = document.querySelector('#sheetBody input[data-bool="modeUnknown"]'); return !!a && !!b && a.checked && b.checked && /don’t say their level/.test(a.parentElement.textContent);`));
    check('phase 2 (filters): Work mode lists Remote, Hybrid and On-site; "Not stated" is the switch, not a fourth option', await js(`return [...document.querySelectorAll('#sheetBody .opt[data-k="workModes"]')].map(o => o.dataset.v).join() === 'Remote,Hybrid,On-site';`));
    check('phase 2 (filters, D5): the Field list says "Computing", not "Software & IT"', await js(`const f = [...document.querySelectorAll('#sheetBody .tri[data-field]')].map(t => t.dataset.field); return f[0] === 'Computing' && !f.includes('Software & IT');`));
    await js(`document.querySelector('#sheetBody .opt[data-k="workModes"][data-v="Remote"]').click(); await w(400); document.querySelector('#sheetBody input[data-bool="modeUnknown"]').click(); return 1;`); await sleep(900);
    check('phase 2 (filters): Remote with the switch off keeps only roles that say so, which is what the "Remote" quick filter means', await js(`return document.querySelector('.qs[data-q="remote"]').classList.contains('on') && !document.querySelector('#sheetBody input[data-bool="modeUnknown"]').checked;`), await js(`return document.querySelector('#chips').textContent;`));
    await js(`document.querySelector('#chips #clearAll')?.click(); document.querySelector('#closeSheet')?.click(); return 1;`); await sleep(500);
    // a saved view sent with the old field name is kept under the new one, and shows "Computing"
    const oldView = await api(B, '/api/filter-sets', { name: 'Old computing view', filters: { fields: ['Software & IT'], specialties: ['Robotics'] } });
    check('phase 2 (saved views, D5): a view saved with "Software & IT" and "Robotics" is kept as "Computing" and "Robotics & Autonomy"', oldView.data.filters?.fields?.join() === 'Computing' && oldView.data.filters.specialties.join() === 'Robotics & Autonomy', JSON.stringify(oldView.data.filters));
    await js(`location.reload(); return 1;`); await sleep(2500);
    await js(`[...document.querySelectorAll('.vw')].find(v => /Old computing view/.test(v.textContent))?.click(); return 1;`); await sleep(900);
    check('phase 2 (saved views, D5): opening it shows the Field chip as "Computing"', await js(`return /Computing/.test(document.querySelector('#chips').textContent) && !/Software & IT/.test(document.body.textContent);`), await js(`return document.querySelector('#chips').textContent;`));
    await api(B, '/api/filter-sets/' + encodeURIComponent(oldView.data.id), null, 'DELETE');
    await js(`document.querySelector('#chips #clearAll')?.click(); return 1;`); await sleep(400);
  }
  // ---------------------------------------------------------------- end polish pass

  // ---------------------------------------------------------------- posting text never fetched (R-4.1-02, build step 16)
  {
    const openJob = async (id, title) => { await js(`location.hash = '#job:${id}'; return 1;`); return waitFor(`document.querySelector('#detail .d-title')?.textContent === ${JSON.stringify(title)}`, 15000); };
    await openJob(ids.textRead, 'Platform Engineer, Text Read');
    const tr = await js(`const s = [...document.querySelectorAll('#detail .sec')].find(x => /^Full posting/.test(x.querySelector('h4')?.textContent || '')); return { h: s?.querySelector('h4')?.textContent || '', why: !!s?.querySelector('#textWhy'), desc: /Python and SQL every day/.test(s?.textContent || '') };`);
    check('step 16: a role whose posting text was read later says "Posting text read on" its date, above the text', /^Full postingPosting text read on \d{1,2} [A-Z][a-z]{2} \d{4}$|^Full postingPosting text read on [A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(tr.h) && !tr.why && tr.desc, JSON.stringify(tr));
    const rd = (await api(B, '/api/job/' + ids.textRead)).data;
    check('step 16: ...and it is read again like any posting: its skills are known', rd.pf?.rd === 1 && rd.skills.some(s => s.name === 'Python'), JSON.stringify(rd.pf));
    await openJob(ids.textWait, 'Platform Engineer, Text Waiting');
    const tw = await js(`return { why: document.querySelector('#textWhy')?.textContent || '', href: document.querySelector('#textWhy a')?.getAttribute('href') || '' };`);
    check('step 16: a role still waiting says so, with its link', /^Posting text not read yet\. Lookout reads it from the employer’s careers board in the background\. Open the posting$/.test(tw.why) && /smartrecruiters\.com\/marlowedata\/744000222222222/.test(tw.href), JSON.stringify(tw));
    await openJob(ids.textNone, 'Platform Engineer, Text Elsewhere');
    const tn = await js(`return { why: document.querySelector('#textWhy')?.textContent || '', href: document.querySelector('#textWhy a')?.getAttribute('href') || '', sk: document.querySelector('#detail .outcome, #detail .oc')?.textContent || document.querySelector('#detail').textContent };`);
    check('step 16: a role whose text cannot be read says "Posting text not available" with its link, and "Skills not known"', /^Posting text not available\. Open the posting$/.test(tn.why) && /careers\.marlowedata\.example\/jobs\/77/.test(tn.href) && /Skills not known/.test(tn.sk), JSON.stringify({ why: tn.why, href: tn.href }));
    // Settings, Sources: one row with the count and the pause
    await js(`location.hash = '#settings'; return 1;`); await waitFor(`/read today\\.$/.test(document.querySelector('#textNote')?.textContent || '')`, 15000);
    const row = await js(`const r = document.querySelector('#srcCard #textRow'); return { note: r?.querySelector('#textNote')?.textContent || '', sw: !!r?.querySelector('input.switch#textPause'), on: r?.querySelector('#textPause')?.checked };`);
    check('step 16: Settings, Sources has one row: how many roles still have no posting text, how many can be read, how many were read today, and a pause switch (off)', /^\d+ roles? still have no posting text( \(\d+ can be read from their careers boards\))?; 0 read today\.$/.test(row.note) && row.sw && row.on === false, JSON.stringify(row));
    await js(`document.querySelector('#textPause').click(); return 1;`); await waitFor(`document.querySelector('#textPause').checked && /stops reading posting text/.test(document.querySelector('#srcMsg')?.textContent || '')`, 10000);
    const paused = (await api(B, '/api/meta')).data;
    const waitPaused = (await api(B, '/api/job/' + ids.textWait)).data;
    check('step 16: the pause is saved, and a waiting role then no longer says it will be read', paused.settings.textPause === true && paused.sourceInfo?.text?.paused === true && !waitPaused.textWait, JSON.stringify(paused.sourceInfo?.text));
    await js(`document.querySelector('#textPause').click(); return 1;`); await waitFor(`!document.querySelector('#textPause').checked && /reads posting text again/.test(document.querySelector('#srcMsg')?.textContent || '')`, 10000);
    check('step 16: ...and switched back on', (await api(B, '/api/meta')).data.settings.textPause === false);
  }
  // ---------------------------------------------------------------- R-4.6-15 and R-4.1-16 on screen
  {
    await js(`location.hash = '#jobs'; return 1;`); await sleep(1200);
    await js(`document.querySelector('#chips #clearAll')?.click(); await w(400); document.querySelector('#openFilters').click(); await w(500); document.querySelectorAll('#sheetBody details').forEach(d => d.open = true); return 1;`); await sleep(500);
    const loc = await js(`const i = document.querySelector('#sheetBody input[data-bool="placeUnknown"]'); return { on: i?.checked, text: i?.closest('label')?.textContent.trim() || '' };`);
    check('R-4.6-15: Location has "Include roles that don\'t say where they are", on by default', loc.on === true && loc.text === 'Include roles that don’t say where they are', JSON.stringify(loc));
    { // Location lists real countries, each with the number of roles it gives (R-4.1-15)
      const opts = await js(`return [...document.querySelectorAll('#sheetBody [data-list="loc"] .opt')].map(o => [o.dataset.v, Number((o.querySelector('.n')?.textContent || '').replace(/\\D/g, ''))]);`); const real = opts.filter(([v]) => !/^(Unknown|Remote \(global\))$|country not named$/.test(v)); const { COUNTRY_NAMES } = await import('../src/countries.mjs');
      check('Location lists real countries only, no "Europe (other)", "Latin America" or "Southeast Asia"', real.length >= 2 && real.every(([v]) => COUNTRY_NAMES.includes(v)), JSON.stringify(opts));
    }
    await js(`document.querySelector('#sheetBody input[data-bool="placeUnknown"]').click(); return 1;`); await sleep(700);
    const chip = await js(`return document.querySelector('#chips')?.textContent || '';`);
    check('R-4.6-15: ...switched off, a chip says only roles that say where they are are shown', /Location stated only/.test(chip), chip.slice(0, 200));
    await js(`document.querySelector('#chips #clearAll')?.click(); document.querySelector('#closeSheet')?.click(); return 1;`); await sleep(500);
    await js(`location.hash = '#job:${ids.rich}'; return 1;`); await waitFor(`document.querySelector('#detail .d-title')`, 15000);
    const pay = await js(`const f = [...document.querySelectorAll('#detail .fact')].find(x => x.querySelector('span')?.textContent === 'Pay'); return f?.querySelector('b')?.textContent || '';`);
    check('R-4.1-16: a posting that states no pay says "Pay: Not stated"', pay === 'Not stated', pay);
  }

  // ---------------------------------------------------------------- the careers sites of Google and Microsoft on the Sources screen
  {
    const profileNow = (await api(B, '/api/meta')).data.settings.profile; const live = p => api(B, '/api/settings', { profile: { ...profileNow, ...p } });
    const lines = async () => { const s = (await api(B, '/api/meta')).data.sources; return ['google-careers', 'microsoft-careers'].map(id => s.find(x => x.id === id)?.note || ''); };
    await live({ country: '', mayWorkIn: [] }); const nowhere = await lines(); await live({ country: 'India', mayWorkIn: ['Germany'] }); const two = await lines(); await live({ country: 'India', mayWorkIn: [] });
    check('careers sites: with no country in the profile the rows say only the remote roles are read, and how to change that', nowhere.every(t => /No profile names a country from Lookout’s list, so only (?:Google|Microsoft)’s remote roles are read\. Set the country you live in on your profile/.test(t)) && /remote anywhere 20 of 40/.test(nowhere[0]) && !nowhere.some(t => /India|worldwide/.test(t)), JSON.stringify(nowhere));
    check('careers sites: a country added to the profile shows in both rows at once as not read yet, with no restart', two.every(t => /Not read yet: Germany\./.test(t)) && /India 20 of 230/.test(two[0]) && /India \(192 roles, /.test(two[1]), JSON.stringify(two));
    { // the starting view and the command list follow the country (R-4.6-15), in the window too
      const first = async () => (await api(B, '/api/meta')).data.filterSets[0]; const post = (v, more) => api(B, '/api/filter-sets', { id: v.id, name: v.name, alert: v.alert, filters: v.filters, ...more });
      const look = async () => {
        await js(`location.reload(); return 1;`).catch(() => 0); await sleep(1500); await waitFor(`document.querySelectorAll('.vw').length`, 15000);
        return js(`document.querySelector('#openPalette').click(); await w(300); const t = document.querySelector('#palList').innerText.split('\\n').map(x => x.trim()); document.querySelector('#palBg').classList.add('hidden'); return { t, ask: document.querySelector('#liForm').searches.placeholder, views: [...document.querySelectorAll('.vw')].map(x => x.textContent.replace(/\\s+/g, ' ').trim()) };`);
      };
      await live({ country: 'Poland' }); const v1 = await first(), w1 = await look(); await post(v1, { loud: 'low' }); await live({ country: '' }); const v2 = await first(), w2 = await look();
      check('starting view: it goes with the country set in the profile, also after its bell was changed', v1.name === 'Poland · software internships' && v1.filters.countries.join() === 'Poland,Remote (global)' && v2.name === 'Software internships' && v2.loud === 'low' && !v2.filters.countries?.length && w1.views.some(x => /^Poland · software internships/.test(x)) && w2.views.some(x => /^Software internships/.test(x)), JSON.stringify([v1, v2, w1.views, w2.views]));
      check('command list: it offers the country the person lives in, and none while none is set', w1.t.includes('Poland') && !w1.t.includes('India') && !w2.t.includes('India') && !w2.t.includes('Poland') && w2.t.includes('Remote only'), JSON.stringify([w1.t.length, w2.t.filter(x => /India|Poland/.test(x))]));
      await post(v2, { filters: { ...v2.filters, age: '30d' } }); await live({ country: 'India' }); await look(); const v3 = await first();
      check('starting view: once the person changes its filters it is theirs, and stays as it is', v3.name === 'Software internships' && v3.filters.age === '30d' && !v3.follows, JSON.stringify(v3));
    }
    await js(`location.hash = '#sources'; return 1;`); await waitFor(`document.querySelector('#srcTable [data-src="microsoft-careers"]')`, 15000);
    const ROW = `const row = id => { const r = document.querySelector('#srcTable [data-src="' + id + '"]')?.closest('tr'); return r && { on: r.querySelector('input').checked, link: r.querySelector('td a')?.getAttribute('href') || '', name: r.querySelector('td a')?.textContent, state: r.querySelector('.state')?.textContent, why: r.querySelector('.state')?.title || '', note: r.querySelector('.src-note')?.textContent || '', inputs: r.querySelectorAll('input,button').length }; };`;
    const cs = await js(`${ROW} return { g: row('google-careers'), m: row('microsoft-careers'), notes: document.querySelectorAll('#srcTable .src-note').length };`);
    check('careers sites: each has a row on the Sources screen, on, with a link to its job search and one switch', cs.g?.on && cs.m?.on && cs.g.name === 'Google careers' && cs.m.name === 'Microsoft careers' && /^https:\/\/www\.google\.com\/about\/careers\//.test(cs.g.link) && /^https:\/\/apply\.careers\.microsoft\.com\//.test(cs.m.link) && cs.g.inputs === 1 && cs.m.inputs === 1, JSON.stringify(cs));
    check('careers sites: the row says in words how much of the site is read, and the state is OK', cs.g?.state === 'OK' && /newest 20 roles only: India 20 of 230/.test(cs.g.note), cs.g?.note);
    check('careers sites: a site that asked to slow down says "Waiting", why, and until when; no other source has such a line', cs.m?.state === 'Waiting' && /asked Lookout to slow down, so Lookout leaves it alone until 18:40\.$/.test(cs.m.note) && /slow down/.test(cs.m.why) && cs.notes === 2, JSON.stringify(cs.m));
    // light, dark and a phone's width: the line stays inside its cell and can be read
    const fits = async () => js(`return [...document.querySelectorAll('#srcTable .src-note')].map(n => { const a = n.getBoundingClientRect(), b = n.closest('td').getBoundingClientRect(); return a.width > 80 && a.height > 10 && a.left >= b.left - 1 && a.right <= b.right + 1 && a.bottom <= b.bottom + 1; });`);
    const wide = await fits(); await br.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); await sleep(500);
    const slim = await fits(); const over = await js(`return document.documentElement.scrollWidth - innerWidth;`); await br.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(300);
    check('careers sites: the line stays inside its cell on a wide window and at a phone\'s width, and the page does not scroll sideways', wide.length === 2 && wide.every(Boolean) && slim.length === 2 && slim.every(Boolean) && over <= 0, JSON.stringify([wide, slim, over]));
    await js(`document.querySelector('#srcTable [data-src="google-careers"]').click(); return 1;`); await waitFor(`document.querySelector('#srcTable [data-src="google-careers"]')?.checked === false && !document.querySelector('#srcTable [data-src="google-careers"]').closest('tr').querySelector('.src-note')`, 10000);
    const off = await js(`${ROW} return row('google-careers');`);
    check('careers sites: switched off, the row says Off, and nothing about reading', off?.on === false && off.state === 'Off' && off.note === '' && (await api(B, '/api/meta')).data.settings.offSources.includes('google-careers'), JSON.stringify(off));
    await js(`document.querySelector('#srcTable [data-src="google-careers"]').click(); return 1;`); await sleep(600);
    // the experimental ones: labelled, off, saying nothing about reading, and their row asks as Settings does
    for (const [key, name, link] of [['amazon-careers', 'Amazon careers', /^https:\/\/atoz\.amazon\//], ['apple-careers', 'Apple careers', /^https:\/\/jobs\.apple\.com\//]]) {
      const x = await js(`${ROW} const r = document.querySelector('#srcTable [data-src="${key}"]').closest('tr'); return { ...row('${key}'), tag: r.querySelector('.tag')?.textContent || '' };`);
      const q = await js(`let said = ''; window.confirm = t => { said = t; return false; }; const b = document.querySelector('#srcTable [data-src="${key}"]'); b.click(); await w(600); return (b.checked ? 'ON ' : 'off ') + said.slice(0, 200);`);
      check(`careers sites: ${name} is labelled experimental and says Off, and its switch on the Sources screen asks first too`, x?.on === false && x.state === 'Off' && x.tag === 'experimental' && x.name === name && link.test(x.link) && x.note === '' && /^off .*(terms|conditions) of use/.test(q) && (await api(B, '/api/meta')).data.settings.experimental[key] === false, JSON.stringify([x, q.slice(0, 90)]));
    }
  }

  // ---------------------------------------------------------------- a company whose own websites are closed with its careers site (Amazon, its switch off)
  {
    await js(`location.hash = '#job:${ids.amazon}'; return 1;`); await waitFor(`/does not read Amazon/.test(document.querySelector('#contacts')?.textContent || '')`, 15000);
    const c = await js(`const b = document.querySelector('#contacts'); const r = b?.getBoundingClientRect(); return { t: (b?.textContent || '').replace(/\\s+/g, ' ').trim(), links: [...document.querySelectorAll('#detail a[href]')].filter(a => /amazon\\.jobs/.test(a.href)).length, fits: b && b.scrollWidth <= b.clientWidth + 1 && r.width > 80 };`);
    check('contacts of a company whose websites are closed with its careers site: the role says why in words and where the switch is; its own links still open', /^Lookout does not read Amazon’s own websites for contacts while Amazon’s careers site is switched off\. You can switch it on in Settings, Experimental sources, or open its site yourself\.$/.test(c.t) && c.links > 0 && c.fits, JSON.stringify(c));
    await js(`document.querySelector('#cSwitch').click(); return 1;`); check('...and its button opens the switches in Settings', await waitFor(`location.hash.startsWith('#settings') && document.querySelector('#srcCard [data-exp="amazon-careers"]')?.offsetParent`, 8000), await js(`return location.hash;`));
  }

  // ---------------------------------------------------------------- the list, read again
  // a window that holds the list asks for only the rows made since, with every role's id in order
  { const full = (await api(B, '/api/jobs')).data, since = encodeURIComponent(full.since || ''), none = (await api(B, `/api/jobs?since=${since}`)).data;
    check('the list again: with nothing changed, only the ids, in order', !!full.since && !full.ids && none.jobs.length === 0 && JSON.stringify(none.ids) === JSON.stringify(full.jobs.map(j => j.id)), `${none.jobs.length} rows, ${none.ids?.length} ids`);
    const key = (await api(B, '/api/access')).data.extKey, add = await (await fetch(B + '/api/ext/save', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key }, body: JSON.stringify({ page: { title: 'Backend Engineer, Read Again', company: 'Juniper Lantern', url: 'https://jobs.lever.co/juniperlantern/0a1b2c3d-1111-4222-8333-444455556666', location: 'Remote', description: 'Python and SQL.' } }) })).json(); const more = (await api(B, `/api/jobs?since=${since}`)).data, all = (await api(B, '/api/jobs')).data;
    const held = new Map([...full.jobs, ...more.jobs].map(j => [j.id, j])); check('...a new role comes alone, and what the window then holds is the whole list, row for row', !!add.id && more.jobs.length >= 1 && more.jobs.length < 5 && more.jobs.some(j => j.id === add.id) && JSON.stringify(more.ids.map(id => held.get(id))) === JSON.stringify(all.jobs), `${more.jobs.length} rows`);
    const odd = []; for (const s of ['x', 'abc.1', `${String(full.since).split('.')[0]}.x`, '.', '1.2.3']) { const d = (await api(B, `/api/jobs?since=${encodeURIComponent(s)}`)).data; if (d.ids || d.jobs.length !== all.jobs.length) odd.push(s); } check('...and a mark it does not know gets the whole list', !odd.length, odd.join());
    await api(B, '/api/track', { id: add.id, status: '' }); }

  // ---------------------------------------------------------------- safety, at the end so every screen has been shown
  check('nothing ran from hostile data on any screen', await js(`return window.__pwned === undefined;`), String(await js(`return window.__pwned;`)));
  const csp = (await fetch(B + '/')).headers.get('content-security-policy') || '';
  check('the page is served with a Content Security Policy', /script-src 'self'/.test(csp) && !/script-src[^;]*unsafe-inline/.test(csp), csp || 'none');
  const violations = await js(`return window.__csp || [];`);
  check('the policy blocked nothing the app needs', Array.isArray(violations) && violations.length === 0, (violations || []).slice(0, 5).join(' | '));
  check('no script errors', br.errors.length === 0, br.errors.slice(0, 4).join(' || '));
  const hosts = [...new Set(br.outside.map(u => { try { return new URL(u).host; } catch { return u.slice(0, 40); } }))];
  note('requests the page tried to make outside this computer (refused here)', hosts.length ? `${br.outside.length} to ${hosts.join(', ')}` : 'none');
  check('the page asks nothing of Google Fonts (its type is the computer’s own), and the policy no longer allows it', !hosts.some(h => /fonts\.(googleapis|gstatic)\.com/.test(h)) && !/fonts\.(googleapis|gstatic)/.test(csp) && /font-src 'self'/.test(csp), hosts.join(', ') || 'no outside requests');
} catch (e) { check('the test ran to the end', false, e.stack?.split('\n').slice(0, 3).join(' | ')); }
finally { await br?.close(); await server.stop(); if (!await removeDir(dir)) console.log(`  (could not delete the test data folder ${dir})`); }
process.exitCode = done() ? 1 : 0;
