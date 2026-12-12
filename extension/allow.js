// The one switch "Let Lookout fill and send forms by itself", in the panel and on the settings page. On asks the browser
// for the optional permission to read and fill https pages (from the click itself, as browsers require); off gives it
// back. Lookout is told which it is, so it can say what the extension may do.
export const ANY_PAGE = { origins: ['https://*/*'] };
export const ALLOW_LABEL = 'Let Lookout fill and send forms by itself';
export const ALLOW_HINT = 'It reads and fills pages on job sites only for an application you asked for in Lookout, on the form Lookout opened. In Apply for me it presses Submit; in Ask me first you do. It never keeps passwords, and stops for you at a sign-in or a check.';

export const isAllowed = () => chrome.permissions.contains(ANY_PAGE).catch(() => false);
/** Tell the Lookout on this computer whether the extension may act by itself (nothing else is sent). */
export async function tellLookout(on) {
  try { const s = await chrome.storage.local.get({ port: 4173, key: '' }); if (!s.key) return; await fetch(`http://127.0.0.1:${s.port}/api/ext/hello?auto=${on ? 1 : 0}`, { headers: { authorization: `Bearer ${s.key}` }, signal: AbortSignal.timeout(5000) }); } catch { }
}
/** Draw the switch row into `box` and wire it. `onChange(on)` after a change. */
export async function allowRow(box, { onChange = () => {} } = {}) {
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const on = await isAllowed();
  box.innerHTML = `<label class="allow-row"><span><b>${esc(ALLOW_LABEL)}</b><small>${esc(ALLOW_HINT)}</small></span><input type="checkbox" id="allowAuto" aria-label="${esc(ALLOW_LABEL)}"${on ? ' checked' : ''}></label><p class="msg" id="allowMsg"></p>`;
  const sw = box.querySelector('#allowAuto'); const msg = t => { box.querySelector('#allowMsg').textContent = t; };
  sw.addEventListener('change', async () => {
    const want = sw.checked; let now = false;
    try { now = want ? await chrome.permissions.request(ANY_PAGE) : !(await chrome.permissions.remove(ANY_PAGE)); } catch (e) { now = await isAllowed(); msg(String(e?.message || e)); }
    sw.checked = now; await tellLookout(now); onChange(now);
    msg(want && !now ? 'The browser did not give the permission, so Lookout acts only when you click it.' : now ? 'On. Lookout fills the forms it opens for you, and in Apply for me sends them.' : 'Off. Lookout acts only when you click it.');
  });
  return on;
}
