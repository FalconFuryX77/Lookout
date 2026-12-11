// Takes the pictures the in-app guide shows (public/guide/*.webp) from the app itself, on made-up data, with a
// numbered marker on each part a caption explains. Run it after a change to how a screen looks:
//   npm run guide-shots
// The numbers in a picture must agree with the list under it in public/index.html (the guide card): change both.
// A marker whose part is not on screen is reported and the run fails, so a picture never ships without its numbers.
import fs from 'node:fs';
import path from 'node:path';
import { startServer, openBrowser, api, sleep, testPort, removeDir, APP } from './lib.mjs';
import { makeData } from './fixture.mjs';

const OUT = path.join(APP, 'public', 'guide');
fs.mkdirSync(OUT, { recursive: true });
const { dir } = await makeData();
const server = await startServer(dir, testPort());
const B = server.url;
const problems = []; let br;

// [number, selector, where the marker sits on the part: 'l' its left end (default), 'r' its right end, 'c' its middle]
const SHOTS = [
  { name: 'jobs', hash: '#jobs', marks: [[1, '#q'], [2, '#openFilters'], [3, '#quick .qs'], [4, '#list .row .r-title'], [5, '#list .r-fit'], [6, '#list .row .r-acts', 'r'], [7, '#sideViews'], [8, '#who'], [9, '#engine']] },
  { name: 'role', tall: 1420, hash: '#jobs', before: `const row = [...document.querySelectorAll('#list .row')].find(r => r.querySelector('.r-fit')) || document.querySelector('#list .row'); row.click(); await w(1500);`,
    marks: [[1, '.d-title'], [2, '#dApply'], [3, '#dSave'], [4, '.btn-pair'], [5, '#dHide'], [6, '#detail .matchcard'], [7, '#detail .chipset'], [8, '#contacts']] },
  { name: 'signals', hash: '#signals', marks: [[1, '#predSeg'], [2, '#predQ'], [3, '#predBody a'], [4, '#predBody .pred-links'], [5, '#sigSeg'], [6, '#sigTable tbody tr']] },
  { name: 'pipeline', hash: '#pipeline', marks: [[1, '#kanban .col-h'], [2, '#kanban .pcard'], [3, '#kanban .pc-ask']] },
  { name: 'sources', hash: '#sources', marks: [[1, '#discTiles'], [2, '#tierBar'], [3, '#watchForm']] },
  { name: 'profile', tall: 1500, hash: '#settings', before: `document.querySelector('#setTabs [data-group="you"]').click(); document.querySelector('#setScroll').scrollTop = 0; await w(300);`, marks: [[1, '#setTop'], [2, '#profSel'], [3, '#cvDrop'], [4, '#scanBox']] },
  { name: 'alerts', hash: '#settings', before: `document.querySelector('#setTabs [data-group="alerts"]').click(); document.querySelector('#pushForm').scrollIntoView({ block: 'start' }); await w(500);`, marks: [[1, '#pushWho'], [2, '#pushForm [name="ntfyTopic"]'], [3, '#pushForm [name="ntfyToken"]'], [4, '#testPush'], [5, '#pushForm [data-clear]', 'r']] },
  { name: 'appearance', tall: 1300, hash: '#settings', before: `document.querySelector('#setTabs [data-group="app"]').click(); document.querySelector('#apprCard').scrollIntoView({ block: 'start' }); await w(500);`, marks: [[1, '#themePick'], [2, '#accentIn'], [3, '#densitySeg'], [4, '[data-side="signals"]', 'r']] },
];

try {
  // a made-up person, so rows show a match; the fixture's deliberately hostile company stays out of the pictures
  await api(B, '/api/settings', { profile: { name: 'Sam Example', headline: 'Computer science undergraduate', skills: ['Python', 'SQL', 'Docker', 'TypeScript', 'React', 'Git', 'PostgreSQL', 'AWS'], yearsExp: 0 } });
  await api(B, '/api/profiles', { action: 'rename', id: 'p1', label: 'Sam Example' });
  await api(B, '/api/block', { company: 'Zz Hostile Example' });
  br = await openBrowser(B, { width: 1400, height: 860 }); // wide enough for the sidebar to show its labels
  const { js, send, goto, waitFor } = br;
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "try { localStorage.setItem('lk2.tour', 'true'); localStorage.setItem('lk2.welcomed.p1', 'true'); localStorage.setItem('lk2.theme', JSON.stringify('light')); } catch {}" });
  const save = async name => { const r = await send('Page.captureScreenshot', { format: 'webp', quality: 80 }); const buf = Buffer.from(r.result.data, 'base64'); fs.writeFileSync(path.join(OUT, `${name}.webp`), buf); return buf.length; };
  for (const s of SHOTS) {
    // a screen whose numbered parts do not all fit the usual window gets a taller picture (tall: N)
    await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: s.tall || 860, deviceScaleFactor: 1, mobile: false });
    await goto(`${B}/${s.hash}`); await waitFor(`document.querySelector('#list .row')`); await sleep(1300);
    if (s.before) { const r = await js(`${s.before} return 1;`); if (r !== 1) problems.push(`${s.name}: ${r}`); }
    const missing = await js(`document.querySelectorAll(".gs-mark").forEach(e => e.remove()); const marks = ${JSON.stringify(s.marks)}; const missing = [];
      for (const [n, sel, where] of marks) {
        const el = document.querySelector(sel); const r = el?.getBoundingClientRect();
        if (!r || !r.width || r.bottom < 12 || r.top > innerHeight - 12) { missing.push(n + ' ' + sel); continue; }
        const b = document.createElement('div'); b.className = 'gs-mark'; b.textContent = n;
        const x = where === 'r' ? r.right - 4 : where === 'c' ? r.left + r.width / 2 - 11 : r.left - 22; // beside the part, not over its first letters
        b.style.cssText = 'position:fixed;z-index:99999;left:' + Math.max(2, Math.min(innerWidth - 24, x)) + 'px;top:' + Math.max(2, r.top - 8) + 'px;width:22px;height:22px;border-radius:50%;background:#1d4ed8;color:#fff;font:700 12px/22px system-ui,sans-serif;text-align:center;box-shadow:0 0 0 2px #fff,0 1px 4px rgba(0,0,0,.45)';
        document.body.append(b);
      }
      return missing;`);
    if (!Array.isArray(missing)) problems.push(`${s.name}: ${missing}`); else for (const m of missing) problems.push(`${s.name}: marker ${m} is not on screen`);
    // the pictures are public: a Windows user folder on screen (the data file's path) shows as C:\Users\you
    await js(`const t = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = t.nextNode())) if (/[A-Za-z]:\\\\Users\\\\/i.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(/([A-Za-z]:\\\\Users\\\\)[^\\\\\\s]+/gi, '$1you'); return 1;`);
    await sleep(150);
    console.log(`  ${s.name}.webp  ${(await save(s.name) / 1024).toFixed(0)} KB`);
  }
  // the same Jobs screen as a phone lays it out (Settings → Other devices)
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await goto(`${B}/#jobs`); await waitFor(`document.querySelector('#list .row')`); await sleep(1500);
  console.log(`  phone.webp  ${(await save('phone') / 1024).toFixed(0)} KB`);
} catch (e) { problems.push(e.stack || String(e)); }
finally { await br?.close(); await server.stop(); await removeDir(dir); }
if (problems.length) { console.log('\nNot right:\n  ' + problems.join('\n  ')); process.exitCode = 1; } else console.log(`\nGuide pictures written to ${OUT}`);
