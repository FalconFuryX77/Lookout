// Marks the toolbar icon with a small dot on profile pages of the sites in profiles.js, so you know the
// Lookout button can pick up skills there. This uses the browser's own page rules (declarativeContent):
// the browser matches the address itself and never tells the extension which pages you visit.
import { PROFILE_SITES } from './profiles.js';
import { makeAutoApply } from './autoapply.js';

async function dotted(size) {
  const blob = await (await fetch(chrome.runtime.getURL(`icons/${size}.png`))).blob();
  const bmp = await createImageBitmap(blob);
  const c = new OffscreenCanvas(size, size); const g = c.getContext('2d');
  g.drawImage(bmp, 0, 0, size, size);
  const r = Math.max(2.5, size * 0.2), x = size - r - 0.5, y = size - r - 0.5;
  g.beginPath(); g.arc(x, y, r + Math.max(1, size * 0.06), 0, Math.PI * 2); g.fillStyle = '#121712'; g.fill();
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = '#a6dcae'; g.fill(); // the mark's own green
  return g.getImageData(0, 0, size, size);
}
async function install() {
  try {
    const imageData = { 16: await dotted(16), 32: await dotted(32) };
    await chrome.declarativeContent.onPageChanged.removeRules(undefined);
    await chrome.declarativeContent.onPageChanged.addRules([{
      conditions: PROFILE_SITES.map(s => new chrome.declarativeContent.PageStateMatcher({ pageUrl: { urlMatches: s.rule } })),
      actions: [new chrome.declarativeContent.SetIcon({ imageData })],
    }]);
  } catch (e) { console.warn('Lookout: could not set up the profile-page dot:', e?.message || e); }
}
chrome.runtime.onInstalled.addListener(install);
chrome.runtime.onStartup.addListener(install);

// ---- "Let Lookout fill and send forms by itself" (the optional permission for https pages, asked from a click in the
// panel or the settings page). Without it nothing below runs, and the extension works only when you click it. The work
// itself is in autoapply.js; this file only hands it the browser's APIs.
const ANY_PAGE = { origins: ['https://*/*'] };
const runsArea = chrome.storage.session || chrome.storage.local; // this browser session only, where the browser allows
const settings = () => chrome.storage.local.get({ port: 4173, key: '' });
async function lookout(path, { method = 'GET', body, timeoutMs = 20000 } = {}) {
  const s = await settings(); if (!s.key) throw Object.assign(new Error('not paired'), { status: 0 });
  let r; try { r = await fetch(`http://127.0.0.1:${s.port}${path}`, { method, headers: { authorization: `Bearer ${s.key}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeoutMs) }); }
  catch (e) { throw Object.assign(new Error('Lookout is not running'), { status: 0 }); }
  const d = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(d.error || `Lookout answered ${r.status}`), { status: r.status }); return d;
}
async function lookoutBytes(path) {
  const s = await settings();
  const r = await fetch(`http://127.0.0.1:${s.port}${path}`, { headers: { authorization: `Bearer ${s.key}` }, signal: AbortSignal.timeout(90000) });
  if (!r.ok) return null;
  const bytes = new Uint8Array(await r.arrayBuffer()); let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const core = makeAutoApply({
  lookout, lookoutBytes,
  exec: (tabId, func, args, frameIds) => chrome.scripting.executeScript({ target: frameIds ? { tabId, frameIds } : { tabId, allFrames: true }, func, args }),
  tabUrl: async tabId => (await chrome.tabs.get(tabId)).url || '',
  runs: { get: async () => (await runsArea.get({ lookoutRuns: {} })).lookoutRuns, set: runs => runsArea.set({ lookoutRuns: runs }) },
  local: { get: d => chrome.storage.local.get(d), set: o => chrome.storage.local.set(o) },
  // the long poll for the person's agent (src/formhands.mjs) runs in this service worker; calling an extension API
  // between polls tells the browser the worker is busy (a waiting fetch alone may not, in Manifest V3)
  keepAlive: () => { chrome.runtime.getPlatformInfo(() => { }); },
  // a backstop for the long poll while the agent is at work: if the browser stops this worker, the alarm (every 30
  // seconds, the shortest the browser allows) starts the poll again; it is cleared when Lookout has no form for the agent
  onHands: on => { try { if (on) chrome.alarms.create('lookout-hands', { periodInMinutes: 0.5 }); else chrome.alarms.clear('lookout-hands'); } catch { } },
});
chrome.alarms?.onAlarm.addListener(a => { if (a.name === 'lookout-hands') core.handsLoop(); });
const allowed = () => chrome.permissions.contains(ANY_PAGE).catch(() => false);
chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.status !== 'complete' || !/^https:\/\//.test(tab?.url || '')) return;
  if (await allowed()) core.onPage(tabId);
});
chrome.tabs.onRemoved.addListener(tabId => { core.forget(tabId); });
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m?.lookout === 'recheck' && sender.tab?.id !== undefined) { allowed().then(ok => { if (ok) core.onPage(sender.tab.id); }); return false; }
  if (m?.lookout === 'carryOn') { core.carryOn(m.tabId).then(() => reply({ ok: true }), () => reply({ ok: false })); return true; }
  if (m?.lookout === 'stop') { core.stop(m.tabId).then(ok => reply({ ok }), () => reply({ ok: false })); return true; }
  if (m?.lookout === 'agentFill') { core.agentFill(m.tabId).then(r => reply(r), e => reply({ agent: false, why: String(e?.message || e) })); return true; }
  return false;
});
// Lookout shows whether the extension may act by itself (Settings, Applying and the role window)
const tell = on => lookout(`/api/ext/hello?auto=${on ? 1 : 0}`).catch(() => { });
chrome.permissions.onAdded.addListener(() => allowed().then(tell));
chrome.permissions.onRemoved.addListener(() => allowed().then(tell));
