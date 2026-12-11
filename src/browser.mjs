// Reading pages that only fill in after their JavaScript runs (most React / Next.js portfolios, Kaggle,
// LeetCode...). A plain download of those returns an empty shell, so Lookout borrows a browser that is
// already installed, runs it headless (no window) with a throwaway profile, reads the page, and closes it.
//
// Which browser: the one you set in Settings, else your default browser, else the first one found of
// Chrome, Edge, Brave, Vivaldi, Chromium, Opera. They all speak the same remote-control protocol (CDP).
// Firefox is found but not used yet: it speaks a different protocol (WebDriver BiDi).
//
// It is driven over a private pipe (--remote-debugging-pipe), not a network port, so nothing else on this
// computer can connect to it, and it needs no WebSocket support from Node.
import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const KNOWN = [
  // id, name, engine, Windows exe, Windows install paths (relative to Program Files / LocalAppData), mac app, linux commands, Windows ProgId prefixes
  { id: 'chrome', name: 'Google Chrome', engine: 'chromium', exe: 'chrome.exe', win: ['Google/Chrome/Application/chrome.exe'], mac: 'Google Chrome.app/Contents/MacOS/Google Chrome', linux: ['google-chrome', 'google-chrome-stable'], prog: ['ChromeHTML'] },
  { id: 'edge', name: 'Microsoft Edge', engine: 'chromium', exe: 'msedge.exe', win: ['Microsoft/Edge/Application/msedge.exe'], mac: 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge', linux: ['microsoft-edge', 'microsoft-edge-stable'], prog: ['MSEdgeHTM', 'MSEdgeBHTML', 'MSEdgeDHTML'] },
  { id: 'brave', name: 'Brave', engine: 'chromium', exe: 'brave.exe', win: ['BraveSoftware/Brave-Browser/Application/brave.exe'], mac: 'Brave Browser.app/Contents/MacOS/Brave Browser', linux: ['brave-browser', 'brave'], prog: ['BraveHTML', 'BraveBHTML'] },
  { id: 'vivaldi', name: 'Vivaldi', engine: 'chromium', exe: 'vivaldi.exe', win: ['Vivaldi/Application/vivaldi.exe'], mac: 'Vivaldi.app/Contents/MacOS/Vivaldi', linux: ['vivaldi', 'vivaldi-stable'], prog: ['VivaldiHTM'] },
  { id: 'chromium', name: 'Chromium', engine: 'chromium', exe: 'chromium.exe', win: ['Chromium/Application/chrome.exe'], mac: 'Chromium.app/Contents/MacOS/Chromium', linux: ['chromium', 'chromium-browser'], prog: ['ChromiumHTM'] },
  // Opera starts through a launcher that may not pass on "headless" and could open a window: used only when picked by hand
  { id: 'opera', name: 'Opera', engine: 'chromium', manualOnly: true, exe: 'opera.exe', win: ['Programs/Opera/opera.exe', 'Programs/Opera GX/opera.exe', 'Opera/opera.exe'], mac: 'Opera.app/Contents/MacOS/Opera', linux: ['opera'], prog: ['OperaStable', 'OperaGXStable'] },
  { id: 'firefox', name: 'Firefox', engine: 'firefox', exe: 'firefox.exe', win: ['Mozilla Firefox/firefox.exe'], mac: 'Firefox.app/Contents/MacOS/firefox', linux: ['firefox'], prog: ['FirefoxURL', 'FirefoxHTML'] },
];
const run = (cmd, args) => new Promise(res => execFile(cmd, args, { windowsHide: true, timeout: 8000 }, (e, out) => res(e ? '' : String(out))));
const exists = f => { try { return !!f && fs.statSync(f).isFile(); } catch { return false; } };

let found = null; // cached for the life of the process; findBrowsers({ again: true }) looks again
/** Browsers installed on this computer, the default one first. [{ id, name, engine, path, isDefault, usable }] */
export async function findBrowsers({ again = false } = {}) {
  if (found && !again) return found;
  const out = []; const add = (b, p) => { if (exists(p) && !out.some(x => x.path.toLowerCase() === p.toLowerCase())) out.push({ id: b.id, name: b.name, engine: b.engine, path: p, isDefault: false, usable: b.engine === 'chromium', auto: b.engine === 'chromium' && !b.manualOnly }); };
  let defaultId = '';
  if (process.platform === 'win32') {
    const prog = (await run('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice', '/v', 'ProgId'])).match(/ProgId\s+REG_SZ\s+(\S+)/)?.[1] || '';
    defaultId = KNOWN.find(b => b.prog.some(p => prog.startsWith(p)))?.id || '';
    const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean);
    for (const b of KNOWN) {
      for (const hive of ['HKCU', 'HKLM']) { const v = (await run('reg', ['query', `${hive}\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${b.exe}`, '/ve'])).match(/REG_SZ\s+(.+)/)?.[1]?.trim().replace(/^"|"$/g, ''); if (v) add(b, v); }
      for (const r of roots) for (const rel of b.win) add(b, path.join(r, rel));
    }
  } else if (process.platform === 'darwin') {
    for (const b of KNOWN) for (const dir of ['/Applications', path.join(os.homedir(), 'Applications')]) add(b, path.join(dir, b.mac));
  } else {
    for (const b of KNOWN) for (const c of b.linux) { const p = (await run('which', [c])).trim(); if (p) add(b, p); }
    const d = (await run('xdg-settings', ['get', 'default-web-browser'])).toLowerCase();
    defaultId = KNOWN.find(b => d.includes(b.id) || (b.id === 'chrome' && d.includes('google-chrome')))?.id || '';
  }
  for (const b of out) b.isDefault = b.id === defaultId;
  const order = KNOWN.map(b => b.id);
  found = out.sort((a, b) => (b.isDefault - a.isDefault) || (b.usable - a.usable) || order.indexOf(a.id) - order.indexOf(b.id));
  return found;
}

/** The browser to use: the one picked in Settings ('auto', an id, a path, or 'none'), else the best one found. */
export async function pickBrowser(choice = 'auto') {
  if (choice === 'none') return null;
  const list = await findBrowsers();
  if (choice && choice !== 'auto') {
    const byId = list.find(b => b.id === choice && b.usable); if (byId) return byId;
    if (exists(choice)) return { id: 'custom', name: path.basename(choice), engine: /firefox/i.test(choice) ? 'firefox' : 'chromium', path: choice, isDefault: false, usable: !/firefox/i.test(choice) };
  }
  return list.find(b => b.auto) || null;
}

const BLOCK = ['*.png', '*.jpg', '*.jpeg', '*.gif', '*.webp', '*.avif', '*.svg', '*.ico', '*.mp4', '*.webm', '*.mp3', '*.woff', '*.woff2', '*.ttf', '*.otf', '*google-analytics.com*', '*googletagmanager.com*', '*doubleclick.net*', '*hotjar.com*', '*facebook.net*'];

/**
 * Starts the browser headless and returns { name, read(url), close() }. read() gives back what the page shows
 * once its scripts have run: { url, title, text, links: [{ href, text }], meta, jsonld, scripts, generator }.
 */
export async function openBrowser(browser, { log = () => { } } = {}) {
  if (!browser?.usable) throw new Error('No browser that Lookout can drive was found.');
  // throwaway profiles from earlier runs that the browser was still holding when they were deleted
  try { for (const d of fs.readdirSync(os.tmpdir())) if (d.startsWith('lookout-reader-')) { const full = path.join(os.tmpdir(), d); if (Date.now() - fs.statSync(full).mtimeMs > 36e5) fs.rmSync(full, { recursive: true, force: true }); } } catch { }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lookout-reader-'));
  const args = ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--disable-default-apps', '--disable-client-side-phishing-detection', '--mute-audio', '--hide-scrollbars', '--window-size=1366,900', '--no-service-autorun', '--password-store=basic', '--disable-features=Translate,MediaRouter,OptimizationHints,msEdgeSidebarV2,msUndersideButton,msHubApps,msEdgeWelcomePage', 'about:blank'];
  const child = spawn(browser.path, args, { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'], windowsHide: true });
  let stderr = ''; child.stderr.on('data', d => { if (stderr.length < 4000) stderr += d; });
  const toBrowser = child.stdio[3], fromBrowser = child.stdio[4];
  let id = 0; const pend = new Map(); const listeners = new Set(); let buf = ''; let dead = null;
  fromBrowser.on('data', chunk => {
    buf += chunk.toString('utf8'); let i;
    while ((i = buf.indexOf('\0')) >= 0) {
      const raw = buf.slice(0, i); buf = buf.slice(i + 1); let m; try { m = JSON.parse(raw); } catch { continue; }
      if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.bad(new Error(m.error.message)) : p.ok(m.result); }
      else if (m.method) for (const f of listeners) f(m);
    }
  });
  const fail = e => { dead = e; for (const p of pend.values()) p.bad(e); pend.clear(); };
  child.on('error', e => fail(new Error(`${browser.name} could not start (${e.message}).`)));
  child.on('exit', code => fail(new Error(`${browser.name} closed (code ${code}). ${stderr.split('\n').find(l => /error/i.test(l)) || ''}`.trim())));
  toBrowser.on('error', () => { });
  const send = (method, params = {}, sessionId, timeout = 20000) => new Promise((ok, bad) => {
    if (dead) return bad(dead);
    const n = ++id; const t = setTimeout(() => { if (pend.delete(n)) bad(new Error(`${method} timed out`)); }, timeout);
    pend.set(n, { ok: v => { clearTimeout(t); ok(v); }, bad: e => { clearTimeout(t); bad(e); } });
    toBrowser.write(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
  });
  const close = async () => {
    try { await send('Browser.close', {}, undefined, 3000); } catch { }
    try { child.kill(); } catch { }
    setTimeout(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { } }, 1500);
  };
  try { await send('Browser.getVersion', {}, undefined, 15000); }
  catch (e) { await close(); throw new Error(`${browser.name} would not start headless: ${e.message}`); }
  await send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => { });

  async function read(url, { settleMs = 900, maxWaitMs = 12000 } = {}) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p, t) => send(m, p, sessionId, t);
    let loaded = false; const onEv = m => { if (m.sessionId !== sessionId) return; if (m.method === 'Page.loadEventFired') loaded = true; if (m.method === 'Page.javascriptDialogOpening') s('Page.handleJavaScriptDialog', { accept: false }).catch(() => { }); };
    listeners.add(onEv);
    try {
      await s('Page.enable'); await s('Network.enable'); await s('Network.setBlockedURLs', { urls: BLOCK }).catch(() => { });
      await s('Page.navigate', { url }, 25000);
      const t0 = Date.now(); while (!loaded && Date.now() - t0 < maxWaitMs) await new Promise(r => setTimeout(r, 150));
      // wait for the text to stop changing (single-page apps fill in after "load")
      let last = -1, stableSince = Date.now();
      while (Date.now() - t0 < maxWaitMs) {
        const n = await s('Runtime.evaluate', { expression: 'document.body ? document.body.innerText.length : 0', returnByValue: true }).then(r => r.result.value).catch(() => 0);
        if (n !== last) { last = n; stableSince = Date.now(); } else if (Date.now() - stableSince >= settleMs && n > 0) break;
        await new Promise(r => setTimeout(r, 250));
      }
      const r = await s('Runtime.evaluate', { returnByValue: true, expression: `(() => {
        const meta = {}; for (const m of document.querySelectorAll('meta[name], meta[property]')) meta[(m.getAttribute('name') || m.getAttribute('property')).toLowerCase()] = (m.content || '').slice(0, 500);
        const links = [...document.querySelectorAll('a[href]')].slice(0, 800).map(a => ({ href: a.href, text: (a.innerText || a.title || '').replace(/\\s+/g, ' ').trim().slice(0, 120) })).filter(l => /^https?:/.test(l.href));
        const jsonld = [...document.querySelectorAll('script[type="application/ld+json"]')].map(s => s.textContent.slice(0, 20000));
        const scripts = [...document.scripts].map(s => s.src).filter(Boolean).slice(0, 80);
        return { url: location.href, title: document.title, text: (document.body ? document.body.innerText : '').slice(0, 200000), links, meta, jsonld, scripts, generator: meta.generator || '' };
      })()` });
      return r.result.value;
    } finally {
      listeners.delete(onEv);
      await send('Target.closeTarget', { targetId }).catch(() => { });
    }
  }
  /**
   * Print a page Lookout made itself (a CV) to PDF with Page.printToPDF. The page is put in place with
   * Page.setDocumentContent, and every request to the network is blocked, so nothing is fetched while it prints.
   * `fitHeightMm`: when the page is taller than this, it is shrunk to fit (never below 60%). Returns { pdf, scale }.
   */
  // `fitScript`: a function's source that the page runs first with the room it has (in CSS pixels) to fit itself; what it
  // returns comes back as `fit`. `minScale`: the least it may then be shrunk to.
  // `fontReport`: also say, for each font family the page asks for, which installed font drew it.
  async function pdf(html, { fitHeightMm = 0, fitScript = '', minScale = 0.6, fontReport = false } = {}) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p, t) => send(m, p, sessionId, t);
    try {
      await s('Page.enable'); await s('Network.enable'); await s('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*', 'ftp://*'] }).catch(() => { });
      const { frameTree } = await s('Page.getFrameTree');
      await s('Page.setDocumentContent', { frameId: frameTree.frame.id, html });
      await s('Runtime.evaluate', { expression: 'document.fonts ? document.fonts.ready.then(() => 1) : 1', awaitPromise: true, returnByValue: true }).catch(() => { });
      let scale = 1, fit = null;
      if (fitHeightMm > 0) {
        // the page's height at print width: A4 is 210 mm, less the template's 15 mm margins each side
        await s('Emulation.setDeviceMetricsOverride', { width: Math.round((210 - 30) / 25.4 * 96), height: 1200, deviceScaleFactor: 1, mobile: false });
        const room = fitHeightMm / 25.4 * 96;
        if (fitScript) {
          await s('Emulation.setEmulatedMedia', { media: 'print' }).catch(() => { });
          fit = await s('Runtime.evaluate', { expression: `(${fitScript})(${room})`, returnByValue: true }).then(r => r.result.value).catch(() => null);
        }
        const h = await s('Runtime.evaluate', { expression: 'document.body.scrollHeight', returnByValue: true }).then(r => r.result.value).catch(() => 0);
        if (fitScript) await s('Emulation.setEmulatedMedia', { media: '' }).catch(() => { });
        if (h > room) scale = Math.max(minScale, Math.floor((room / h) * 100) / 100);
        await s('Emulation.clearDeviceMetricsOverride').catch(() => { });
      }
      const r = await s('Page.printToPDF', { preferCSSPageSize: true, printBackground: true, scale, displayHeaderFooter: false }, 30000);
      const fonts = fontReport ? await usedFonts(s).catch(() => null) : null;
      return { pdf: Buffer.from(r.data, 'base64'), scale, fit, fonts };
    } finally { await send('Target.closeTarget', { targetId }).catch(() => { }); }
  }
  /** Each font family the page asks for (first in its list) -> the installed fonts that drew it: [{ asked, used: [names] }]. */
  async function usedFonts(s) {
    const n = await s('Runtime.evaluate', { returnByValue: true, expression: `(() => { const seen = new Map(); for (const el of document.body.querySelectorAll('*')) { if (![...el.childNodes].some(c => c.nodeType === 3 && c.textContent.trim())) continue; const f = getComputedStyle(el).fontFamily; if (!seen.has(f) && seen.size < 40) { seen.set(f, 1); el.setAttribute('data-lk-font', f); } } return seen.size; })()` }).then(r => r.result.value);
    if (!n) return [];
    await s('DOM.enable'); await s('CSS.enable');
    const { root } = await s('DOM.getDocument', { depth: 0 });
    const { nodeIds } = await s('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '[data-lk-font]' });
    const out = [];
    for (const id of nodeIds) {
      const a = await s('DOM.getAttributes', { nodeId: id }); const i = a.attributes.indexOf('data-lk-font'); const list = a.attributes[i + 1] || '';
      const { fonts } = await s('CSS.getPlatformFontsForNode', { nodeId: id });
      out.push({ asked: list.split(',')[0].trim().replace(/^["']|["']$/g, ''), list, used: (fonts || []).map(f => f.familyName) });
    }
    return out;
  }
  /**
   * Pictures of a PDF file's pages (PNG), as the browser's own PDF viewer draws them at 100%: `pages` from 1, the page
   * size in points (`widthPt`, `heightPt`), `scale` for sharper pictures. Nothing else is opened.
   */
  async function pictures(file, { pages = 1, widthPt = 595.28, heightPt = 841.89, scale = 1.5 } = {}) {
    const { pathToFileURL } = await import('node:url');
    // the viewer's own zoom makes the picture sharper (a device scale factor would make the viewer draw past the clip)
    // A clip would resize the view and the viewer would place the page again, so the view is the page's own width and
    // the picture is taken whole. The viewer leaves a few pixels above the page; they are left in.
    const w = widthPt * 96 / 72 * scale, h = heightPt * 96 / 72 * scale; const W = Math.round(w), H = Math.ceil(h) + 6; const out = [];
    for (let n = 1; n <= pages; n++) {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const s = (m, p, t) => send(m, p, sessionId, t);
      try {
        await s('Page.enable'); await s('Network.enable'); await s('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*', 'ftp://*'] }).catch(() => { });
        await s('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
        await s('Page.navigate', { url: `${pathToFileURL(file).href}#toolbar=0&navpanes=0&zoom=${Math.round(scale * 100)}&page=${n}` }, 20000);
        await new Promise(r => setTimeout(r, 2200)); // the viewer draws the page after the load event
        const r = await s('Page.captureScreenshot', { format: 'png' }, 20000);
        out.push(Buffer.from(r.data, 'base64'));
      } finally { await send('Target.closeTarget', { targetId }).catch(() => { }); }
    }
    return out;
  }
  log(`reader: started ${browser.name} headless`);
  return { name: browser.name, read, pdf, pictures, close };
}
