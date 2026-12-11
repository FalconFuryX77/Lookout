// An agent's own layout for a CV: an HTML page with its own CSS, in which every piece of content is a slot that Lookout
// fills from the CV's saved lines and the person's header fields. The agent controls the design (colours, fonts, sizes,
// margins, columns, tables, and pictures taken from the template as data: images); Lookout controls the facts.
//
// Slots:
//   data-line="<line id>"              a saved line of the CV (ids from save_cv's answer: "2.1" is section 2, line 1)
//   data-entry="<entry id>/<part>"     an entry's title, detail, dates or link (entry ids like "2.g1")
//   data-field="<field>"               name, headline, email, phone, location, city, country, link:linkedin,
//                                      link:github, link:site
// Text outside a slot is refused, except: a section heading (one of this CV's headings, the template's section names,
// or words Lookout reads as a section heading, such as "Work Experience"), a label from LABELS, and separators.
// Refused outright: scripts, event attributes, forms, frames, objects, embeds, SVG, remote or file addresses anywhere
// (stylesheets, fonts, images: only data: images, each at most 400 KB and 1.5 MB in all), @import, and a link written
// by hand (a link's address always comes from a slot). The page is rebuilt from what was read, so nothing unparsed
// passes through, and it is printed with every network request blocked (src/browser.mjs).
import { decodeEntities } from './util.mjs';
import { headingOf } from './resume.mjs';

export const FIELDS = ['name', 'headline', 'email', 'phone', 'location', 'city', 'country', 'link:linkedin', 'link:github', 'link:site'];
export const ENTRY_PARTS = ['title', 'detail', 'dates', 'link'];
export const LABELS = ['email', 'e-mail', 'mail', 'phone', 'tel', 'telephone', 'mobile', 'location', 'address', 'linkedin', 'github', 'website', 'web', 'site', 'portfolio', 'links', 'contact', 'contact details'];
const SEPARATORS = /[\s|·•–—\-,;:/()[\]+&@»›▪◦●♦◆■□~*.]/g;
const TAGS = new Set('html head body style title meta div span p h1 h2 h3 h4 h5 h6 ul ol li a b strong i em u s small sup sub br hr table thead tbody tfoot tr td th col colgroup caption section header footer main aside article nav figure figcaption img blockquote dl dt dd'.split(' '));
const VOID = new Set(['meta', 'br', 'hr', 'img', 'col']);
const RAW = new Set(['style', 'title']);
const ATTRS = new Set(['class', 'id', 'style', 'lang', 'dir', 'title', 'alt', 'width', 'height', 'colspan', 'rowspan', 'charset', 'data-line', 'data-field', 'data-entry', 'aria-hidden', 'role', 'src', 'span']);
const IMG_MAX = 400e3, IMGS_MAX = 1.5e6;
const DATA_IMG = /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** CSS: what may not be in it. Returns a list of reasons (empty when it is fine). */
export function cssProblems(css, size = { n: 0 }) {
  const out = []; const s = String(css || '');
  if (/@import/i.test(s)) out.push('@import is not allowed: put every style in the page');
  if (/expression\s*\(|javascript:|behavior\s*:|-moz-binding|@namespace/i.test(s)) out.push('the CSS holds something that runs code');
  for (const m of s.matchAll(/url\(\s*(['"]?)([\s\S]*?)\1\s*\)/gi)) {
    const u = m[2].trim();
    if (!DATA_IMG.test(u)) { out.push(`url(${u.slice(0, 60)}) is not allowed: only data: images taken from the template (installed fonts only, nothing fetched)`); continue; }
    if (u.length > IMG_MAX) out.push('a data: image is larger than 400 KB');
    size.n += u.length;
  }
  if (/@font-face[^}]*src\s*:(?![^}]*local\()/i.test(s)) out.push('@font-face may only name installed fonts with local()');
  return out;
}

/** Parse HTML into a small tree: { tag, attrs: [[name, value]], children } and { text }. Comments are dropped. */
export function parseHtml(html) {
  const root = { tag: '#root', attrs: [], children: [] }; const stack = [root]; const s = String(html || '');
  const re = /<!--[\s\S]*?-->|<![^>]*>|<\?[\s\S]*?\?>|<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>|[^<]+|</g;
  let m;
  while ((m = re.exec(s))) {
    const top = stack[stack.length - 1];
    if (m[2] === undefined) { if (m[0][0] !== '<' || m[0] === '<') top.children.push({ text: decodeEntities(m[0]) }); continue; }
    const tag = m[2].toLowerCase();
    if (m[1]) { const i = stack.map(n => n.tag).lastIndexOf(tag); if (i > 0) stack.length = i; continue; }
    const attrs = [...m[3].matchAll(/([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)].map(a => [a[1].toLowerCase(), decodeEntities(a[2] ?? a[3] ?? a[4] ?? '')]);
    const el = { tag, attrs, children: [] }; top.children.push(el);
    if (RAW.has(tag)) { const end = s.toLowerCase().indexOf(`</${tag}`, re.lastIndex); const raw = s.slice(re.lastIndex, end < 0 ? s.length : end); el.children.push({ text: raw, raw: true }); re.lastIndex = end < 0 ? s.length : s.indexOf('>', end) + 1; continue; }
    if (!VOID.has(tag) && !m[4]) stack.push(el);
  }
  return root;
}
const attr = (el, k) => el.attrs.find(a => a[0] === k)?.[1];
const walk = (n, f, inSlot = false, parents = []) => { f(n, inSlot, parents); if (n.children) { const slot = inSlot || !!(n.tag && (attr(n, 'data-line') !== undefined || attr(n, 'data-field') !== undefined || attr(n, 'data-entry') !== undefined)); for (const c of n.children) walk(c, f, slot, [...parents, n]); } };

/**
 * Check an agent's layout against a saved CV. `ids`: { lines: Set, entries: Set }; `headings`: allowed heading texts.
 * Returns { errors: [reasons], tree, slots: { lines: [ids], entries, fields }, images: bytes }.
 */
export function checkLayout(html, { ids, headings = [] }) {
  const errors = []; const size = { n: 0 }; const used = { lines: [], entries: [], fields: [] };
  if (typeof html !== 'string' || !html.trim()) return { errors: ['layout is an HTML page as a string'] };
  if (html.length > 3e6) return { errors: ['the layout is larger than 3 MB'] };
  const tree = parseHtml(html);
  const allowed = new Set([...headings, ...LABELS].map(h => String(h).toLowerCase().replace(SEPARATORS, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean));
  const bad = new Set();
  walk(tree, (n, inSlot, parents) => {
    if (n.text !== undefined) {
      const p = parents[parents.length - 1];
      if (n.raw) { if (p?.tag === 'style') for (const e of cssProblems(n.text, size)) errors.push(e); return; }
      if (inSlot) return;
      const words = n.text.replace(SEPARATORS, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
      if (words && !allowed.has(words) && !headingOf(n.text.trim())) bad.add(n.text.trim().slice(0, 80));
      return;
    }
    if (n.tag === '#root') return;
    if (!TAGS.has(n.tag)) { errors.push(`<${n.tag}> is not allowed in a CV layout`); return; }
    for (const [k, v] of n.attrs) {
      if (/^on/i.test(k)) errors.push(`${k} on <${n.tag}>: no event attributes`);
      else if (k === 'href') errors.push(`a link's address is never written by hand: use data-field="link:..." or data-entry=".../link" on the <a>`);
      else if (k === 'style') for (const e of cssProblems(v, size)) errors.push(e);
      else if (k === 'src') { if (n.tag !== 'img' || !DATA_IMG.test(v)) errors.push('an image must be a data: image taken from the template (png, jpeg, gif or webp)'); else { if (v.length > IMG_MAX) errors.push('a data: image is larger than 400 KB'); size.n += v.length; } }
      else if (!ATTRS.has(k) && !/^aria-/.test(k)) errors.push(`the attribute ${k} is not allowed`);
      else if (/javascript:|vbscript:/i.test(v)) errors.push(`${k} holds a script address`);
    }
    if (n.tag === 'meta' && n.attrs.some(([k]) => k !== 'charset')) errors.push('<meta> may only give the charset');
    if (n.tag === 'img' && !attr(n, 'src')) errors.push('<img> without a data: src');
    const line = attr(n, 'data-line'), field = attr(n, 'data-field'), entry = attr(n, 'data-entry');
    if (line !== undefined) { if (!ids.lines.has(line)) errors.push(`data-line="${line}" is not a line of this CV`); else if (used.lines.includes(line)) errors.push(`data-line="${line}" is placed twice`); else used.lines.push(line); }
    if (field !== undefined) { if (!FIELDS.includes(field)) errors.push(`data-field="${field}" is not one of ${FIELDS.join(', ')}`); else used.fields.push(field); }
    if (entry !== undefined) { const [id, part] = entry.split('/'); if (!ids.entries.has(id) || !ENTRY_PARTS.includes(part)) errors.push(`data-entry="${entry}" is not an entry of this CV with a part (${ENTRY_PARTS.join(', ')})`); else used.entries.push(entry); }
  });
  if (size.n > IMGS_MAX) errors.push('the data: images come to more than 1.5 MB');
  if (bad.size) errors.push(`text outside a slot: ${[...bad].slice(0, 8).map(t => `"${t}"`).join(', ')}. Every fact goes in a slot (data-line, data-entry, data-field); only section headings, labels (${LABELS.slice(0, 6).join(', ')}, ...) and separators may be written in the layout`);
  return { errors: [...new Set(errors)], tree, slots: used, images: size.n };
}

const linkText = u => String(u || '').trim().replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/+$/, '');
const hrefOf = u => (/^https?:\/\//i.test(String(u).trim()) ? String(u).trim() : `https://${String(u).trim()}`);
const PRUNE = new Set(['li', 'p', 'dd', 'dt']);
const hasText = n => (n.text !== undefined ? !!n.text.trim() && !n.raw : n.tag === 'img' || (n.children || []).some(hasText));

/**
 * The page to print: the layout with every slot filled. `lines`: Map id -> text (printable lines only), `entries`:
 * Map id -> { title, detail, dates, link }, `fields`: { name, email, ... 'link:github': url } (the person's choices
 * applied). A slot with nothing to print is taken out, and so is a list item or paragraph left empty by it.
 * Returns { html, placed, empty: [slots with nothing to print] }.
 */
export function fillLayout(tree, { lines, entries, fields, title = 'CV' }) {
  const empty = []; let placed = 0;
  const fill = n => {
    if (!n.tag || n.tag === '#root') return n;
    // what checkLayout refuses never reaches the page, even from a layout stored before a rule changed
    if (!TAGS.has(n.tag)) return null;
    n = { ...n, attrs: n.attrs.filter(([k, v]) => (ATTRS.has(k) || /^aria-/.test(k)) && !/^on/i.test(k) && !/javascript:|vbscript:/i.test(v) && !(k === 'src' && !DATA_IMG.test(v)) && !(k === 'style' && cssProblems(v).length)) };
    if (n.tag === 'style' && cssProblems(n.children.map(c => c.text || '').join('')).length) return null;
    const line = attr(n, 'data-line'), field = attr(n, 'data-field'), entry = attr(n, 'data-entry');
    let value = null, link = '';
    if (line !== undefined) value = lines.get(line) ?? '';
    else if (field !== undefined) { value = fields[field] || ''; if (field.startsWith('link:')) { link = value; value = linkText(value); } }
    else if (entry !== undefined) { const [id, part] = entry.split('/'); const e = entries.get(id) || {}; value = e[part] || ''; if (part === 'link') { link = value; value = linkText(value); } }
    if (value !== null) {
      if (!value) { empty.push(line ?? field ?? entry); return null; }
      placed++;
      const attrs = n.attrs.filter(([k]) => k !== 'href'); if (link && n.tag === 'a') attrs.push(['href', hrefOf(link)]);
      return { ...n, attrs, children: [{ text: value }] };
    }
    const children = (n.children || []).map(c => (c.tag ? fill(c) : c)).filter(Boolean);
    const out = { ...n, children };
    if (PRUNE.has(n.tag) && n.children.some(c => c.tag) && !hasText(out)) return null;
    return out;
  };
  const root = fill({ ...tree, children: tree.children.map(c => (c.tag ? fill(c) : c)).filter(Boolean) });
  const ser = n => {
    if (n.text !== undefined) return n.raw ? n.text.replace(/<\/(style|title)/gi, '') : esc(n.text);
    if (n.tag === '#root') return n.children.map(ser).join('');
    if (n.tag === 'title') return '';
    const a = n.attrs.map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
    return VOID.has(n.tag) ? `<${n.tag}${a}>` : `<${n.tag}${a}>${n.children.map(ser).join('')}</${n.tag}>`;
  };
  let body = ser(root);
  const head = `<meta charset="utf-8"><title>${esc(title)}</title><style>@page{size:A4}html,body{margin:0}</style>`;
  // the agent's own <style> comes after Lookout's defaults, so its @page and margins win
  body = /<head[\s>]/i.test(body) ? body.replace(/<head([^>]*)>/i, `<head$1>${head}`) : /<html[\s>]/i.test(body) ? body.replace(/<html([^>]*)>/i, `<html$1><head>${head}</head>`) : `<html><head>${head}</head><body>${body}</body></html>`;
  return { html: `<!doctype html>${body}`, placed, empty };
}
