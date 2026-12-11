// Apply the saved look before first paint (no flash). A file of its own, not inline, so the page's security
// policy can refuse every inline script.
//
// The accent colour is applied here too. One the person picked (lk2.accent) is never used raw: its lightness is moved,
// hue and saturation kept, until it reads on every surface of the theme in use: on its own, on its own tint, and as the
// focus ring. What is drawn on top of it is black or white, whichever contrasts more. The themes are in themes.css.
var lkTheme = (function () {
  var root = document.documentElement, SURF = ['--bg', '--panel', '--raised', '--hover', '--active'], OWN = ['--live', '--live-dim', '--live-ink'];
  // "#rgb", "#rrggbb", "rgb(…)" or "rgba(…)" → [r, g, b, a]; anything else → null
  function rgb(s) {
    s = String(s || '').trim(); var m, p;
    if ((m = /^#([0-9a-f]{3})$/i.exec(s))) s = '#' + m[1].replace(/./g, '$&$&');
    if ((m = /^#([0-9a-f]{6})$/i.exec(s))) return [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4), 16), 1];
    if ((m = /^rgba?\(([^)]+)\)$/i.exec(s))) { p = m[1].trim().split(/[\s,\/]+/).map(parseFloat); if (p.length >= 3 && !p.some(isNaN)) return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
    return null;
  }
  function hex(c) { return '#' + [0, 1, 2].map(function (i) { return ('0' + Math.round(c[i]).toString(16)).slice(-2); }).join(''); }
  function lum(c) { var f = function (v) { v /= 255; return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); }
  function ratio(a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); } // the WCAG contrast ratio, 1 to 21
  function over(c, a, bg) { return [0, 1, 2].map(function (i) { return c[i] * a + bg[i] * (1 - a); }); } // c at opacity a, painted on bg
  function hsl(c) { var r = c[0] / 255, g = c[1] / 255, b = c[2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2, h = 0, s = 0; if (d) { s = d / (1 - Math.abs(2 * l - 1)); h = 60 * (mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4); } return [h, s, l]; }
  function unhsl(h, s, l) { var a = s * Math.min(l, 1 - l), f = function (n) { var k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); }; return [f(0), f(8), f(4)]; }
  function saved() { try { var a = JSON.parse(localStorage.getItem('lk2.accent')); return /^#[0-9a-f]{6}$/i.test(a) ? a : null; } catch (e) { return null; } }
  // What a picked colour becomes on the theme that el shows: { live, dim, ink, moved }. A theme's --accent-min is the
  // contrast it asks of an accent on the page and on panels (4.5 when it names none); on the raised, hover and selected
  // surfaces the floor is 4.5, or --accent-min if that is lower. The focus ring (the accent at 75%) must reach 3.
  function fit(el, picked) {
    var cs = getComputedStyle(el), c = rgb(picked); if (!c) return null;
    var surf = SURF.map(function (k) { return rgb(cs.getPropertyValue(k)); }).filter(Boolean);
    // the tint behind accent text: the theme's own is opaque (a fixed colour), so a picked accent's tint is that accent
    // at a low opacity instead (16 %, about as strong as the themes' own tints)
    var dimA = (rgb(cs.getPropertyValue('--live-dim')) || [0, 0, 0, .16])[3];
    var need = parseFloat(cs.getPropertyValue('--accent-min')) || 4.5, a = dimA < 1 ? dimA : .16;
    var ok = function (c) { return surf.every(function (s, i) { var n = i < 2 ? need : Math.min(need, 4.5); return ratio(c, s) >= n && ratio(c, over(c, a, s)) >= n && ratio(over(c, .75, s), s) >= 3; }); };
    var h = hsl(c), l = h[2], up = !!surf.length && lum(surf[0]) < .18, n = 0; // a dark theme lightens the colour, a light one darkens it
    while (!ok(c) && n++ < 100) { l = Math.max(0, Math.min(1, l + (up ? .01 : -.01))); c = unhsl(h[0], h[1], l); }
    return { live: hex(c), dim: 'rgba(' + c.slice(0, 3).join(',') + ',' + a + ')', ink: ratio(c, [255, 255, 255]) >= ratio(c, [0, 0, 0]) ? '#fff' : '#000', moved: hex(c) === hex(rgb(picked)) ? '' : up ? 'lighter' : 'darker' };
  }
  // Put the accent on the page, or on el (a preview swatch): the picked colour fitted to that theme, else the theme's own.
  function accent(el, picked) {
    el = el || root; if (picked === undefined) picked = saved();
    OWN.forEach(function (k) { el.style.removeProperty(k); });
    var f = picked ? fit(el, picked) : null;
    if (f) { el.style.setProperty('--live', f.live); el.style.setProperty('--live-dim', f.dim); el.style.setProperty('--live-ink', f.ink); }
    return f;
  }
  return { accent: accent, fit: fit, saved: saved, rgb: rgb, hex: hex, ratio: ratio, over: over };
})();
// Themes this version no longer has: Paper becomes Light and Slate becomes Dark (and the choice is saved that way).
var LK_RETIRED = { paper: 'light', slate: 'dark' };
try {
  var t = JSON.parse(localStorage.getItem('lk2.theme'));
  if (t && LK_RETIRED[t]) { t = LK_RETIRED[t]; localStorage.setItem('lk2.theme', JSON.stringify(t)); }
  if (t) document.documentElement.dataset.theme = t;
  var d = JSON.parse(localStorage.getItem('lk2.density')); if (d) document.documentElement.dataset.density = d;
  lkTheme.accent();
} catch (e) { }
// Font and text size (polish pass). lkLook.font() and lkLook.size() apply what is saved; app.js saves.
// The text size is CSS zoom in a browser tab only: the desktop window (WebView2, window.chrome.webview) zooms the
// whole view itself, the way Ctrl + does, and remembers it, so the page never adds a zoom of its own there.
var lkLook = (function () {
  var root = document.documentElement, FONTS = ['sans', 'serif', 'mono'];
  function get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function desktop() { return !!(window.chrome && window.chrome.webview); }
  function font() { var f = get('lk2.font'); if (FONTS.indexOf(f) >= 0) root.dataset.font = f; else delete root.dataset.font; }
  // CSS zoom leaves the width rules (@media max-width) reading the window's real width, so at 150% the page would
  // keep its wide layout in what is now a narrow space. Each such rule is moved by the zoom instead: a rule for
  // 1000 px or narrower applies, at 150%, from 1500 real pixels down, where the zoomed page is 1000 px wide.
  function media(z) {
    for (var i = 0; i < document.styleSheets.length; i++) {
      var rules; try { rules = document.styleSheets[i].cssRules; } catch (e) { continue; }
      for (var j = 0; rules && j < rules.length; j++) {
        var r = rules[j]; if (!r.media || !r.media.mediaText) continue;
        if (!r.lkMedia) { if (!/width\s*:\s*\d/.test(r.media.mediaText)) continue; r.lkMedia = r.media.mediaText; }
        var text = r.lkMedia.replace(/(width\s*:\s*)(\d+(?:\.\d+)?)px/g, function (m, a, n) { return a + Math.round(n * z * 100) / 100 + 'px'; });
        if (r.media.mediaText !== text) r.media.mediaText = text;
      }
    }
  }
  function size() {
    var s = get('lk2.size');
    if (desktop() || typeof s !== 'number' || s === 100 || s < 50 || s > 200) { delete root.dataset.size; root.style.removeProperty('--lk-zoom'); media(1); return; }
    root.dataset.size = s; root.style.setProperty('--lk-zoom', String(s / 100)); media(s / 100);
  }
  try { font(); size(); } catch (e) { }
  return { font: font, size: size, desktop: desktop };
})();
