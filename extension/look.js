// The extension's look follows the Lookout app: theme, accent colour, font and density. The app tells the scanner its
// look whenever it changes (POST /api/appearance), a paired extension gets it with /api/ext/hello (popup.js and
// options.js store it as `look`), and this applies it to the popup and the settings page. The last look is kept for
// when Lookout is closed; unpaired, nothing is stored and the page follows the computer's light / dark setting.
// A copy in this page's localStorage applies it before the first paint (chrome.storage only answers later).
(function () {
  var root = document.documentElement;
  var THEMES = ['light', 'dark', 'contrast-light', 'contrast-dark'], FONTS = ['sans', 'serif', 'mono'];
  function lum(hex) { var n = parseInt(hex.slice(1), 16), c = [n >> 16 & 255, n >> 8 & 255, n & 255].map(function (v) { v /= 255; return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; }
  function apply(look) {
    ['--live', '--live-dim', '--live-ink'].forEach(function (k) { root.style.removeProperty(k); });
    delete root.dataset.theme; delete root.dataset.font; delete root.dataset.density;
    if (!look || typeof look !== 'object') return;
    if (THEMES.indexOf(look.theme) >= 0) root.dataset.theme = look.theme;
    if (FONTS.indexOf(look.font) >= 0) root.dataset.font = look.font;
    if (look.density === 'compact') root.dataset.density = 'compact';
    // a picked accent, as the app fitted it to the theme it showed; only when this page shows that same theme
    var dark = matchMedia('(prefers-color-scheme: dark)').matches;
    var shownHere = THEMES.indexOf(look.theme) >= 0 ? look.theme : dark ? 'dark' : 'light';
    if (look.accent && /^#[0-9a-f]{6}$/i.test(look.live || '') && shownHere === look.shown) {
      var n = parseInt(look.live.slice(1), 16), L = lum(look.live);
      root.style.setProperty('--live', look.live);
      root.style.setProperty('--live-dim', 'rgba(' + [n >> 16 & 255, n >> 8 & 255, n & 255].join(',') + ',.16)');
      root.style.setProperty('--live-ink', (1.05 / (L + .05)) >= ((L + .05) / .05) ? '#fff' : '#000');
    }
  }
  try { apply(JSON.parse(localStorage.getItem('lk.look'))); } catch (e) { }
  function fromStore() {
    try {
      chrome.storage.local.get({ look: null }, function (s) {
        try { if (s.look) localStorage.setItem('lk.look', JSON.stringify(s.look)); else localStorage.removeItem('lk.look'); } catch (e) { }
        apply(s.look);
      });
    } catch (e) { }
  }
  fromStore();
  try { chrome.storage.onChanged.addListener(function (ch, area) { if (area === 'local' && 'look' in ch) fromStore(); }); } catch (e) { }
  try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', fromStore); } catch (e) { }
})();
