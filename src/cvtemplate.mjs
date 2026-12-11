// A person's own CV template: a PDF or Word file they chose in Settings, Profile, "Your CV template". The person's agent
// reproduces it as closely as it can: get_cv_template gives it the file's path, a picture of each page (a PDF's pages,
// drawn by the installed browser), what Lookout measured (page size, margins, fonts and sizes per kind of line,
// colours, columns) and the template's text, and save_cv takes the agent's own layout (src/cvlayout.mjs).
// Lookout also reads the layout by fixed rules (no AI): section order and names, heading style, bullets, serif or
// sans, header links. Its own CV page follows those when the agent sends no layout.
//
// The file, its pictures and what was read from it are kept on this computer, in the data folder
// (cv-template/<profile>.*), never sent anywhere by Lookout, and returned only to the person's own page (its name and
// date) and to their agent through the connector.
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { readDoc, unzip } from './doctext.mjs';
import { headingOf } from './resume.mjs';
import { pdfPages, pdfPageSize, pdfPictures } from './cv.mjs';

const SERIF = /times|serif|roman|georgia|garamond|cambria|palatino|charter|antiqua|minion|baskerville|caslon|didot|bodoni|century|merriweather|crimson|lora|constantia|bookman|book|cmr\d|lmroman|sabon|utopia|libertine|tinos/i;
const SANS_WORD = /sans|grotesk|grotesque|helvet|arial|calibri|segoe|roboto|lato|inter\b|open ?sans|source ?sans|verdana|tahoma|carlito|aptos|avenir|futura|gill|montserrat|poppins|nunito|raleway|ubuntu|noto ?sans|arimo|liberation ?sans|dejavu ?sans/i;
const fontClass = name => (SANS_WORD.test(name) ? 'sans' : SERIF.test(name) ? 'serif' : '');
const family = n => String(n || '').replace(/^[A-Z]{6}\+/, '').replace(/#20/g, ' ').replace(/[-,](?:bold|italic|oblique|regular|light|medium|semibold|black|heavy|condensed|bd|it|bi|mt|ps|psmt|boldmt|italicmt|bolditalicmt)\b.*$/i, '').replace(/(?:PSMT|MT|PS)$/,'').trim();

/** A list sign as a file draws it -> its kind. Word's private-use signs (Symbol, Wingdings) count as what they show. */
export function markKind(g) {
  const c = String(g || '');
  if (!c) return '';
  if (/[✓✔☑]||/.test(c)) return 'check';
  if (/[•●∙⦁·]||/.test(c)) return 'dot';
  if (/[-–—−‐]/.test(c)) return 'dash';
  if (/[▪■◆♦▫□◾◼❖]|||||/.test(c)) return 'square';
  if (/[➢►▸▹›»→➤➔>]||||/.test(c)) return 'arrow';
  if (/[◦○o]|/.test(c)) return 'circle';
  if (c === '*') return 'dot';
  return '';
}
const majority = (list, min = 1) => { const m = new Map(); for (const v of list) if (v) m.set(v, (m.get(v) || 0) + 1); const top = [...m].sort((a, b) => b[1] - a[1])[0]; return top && top[1] >= min ? top[0] : ''; };
const linkKind = u => { const s = String(u).toLowerCase(); return /linkedin\./.test(s) ? 'linkedin' : /github\./.test(s) ? 'github' : /^mailto:|^tel:/.test(s) ? '' : 'site'; };

// ---------------------------------------------------------------- what a PDF says about its fonts and drawn rules
function pdfExtras(buf) {
  const s = buf.toString('latin1'); const texts = [s]; let total = 0;
  const re = /stream\r?\n/g; let m;
  while ((m = re.exec(s)) && total < 30e6) {
    const start = m.index + m[0].length; const end = s.indexOf('endstream', start); if (end < 0) break;
    const dict = s.slice(Math.max(0, m.index - 400), m.index);
    if (/\/FlateDecode/.test(dict.slice(dict.lastIndexOf('<<')))) { try { const d = zlib.inflateSync(buf.subarray(start, end), { maxOutputLength: 8e6 }).toString('latin1'); total += d.length; texts.push(d); } catch { } }
    re.lastIndex = end;
  }
  const fonts = []; let rules = 0;
  for (const t of texts) {
    for (const f of t.matchAll(/\/BaseFont\s*\/([^\s/<>[\]()]+)/g)) fonts.push(family(f[1]));
    // a thin wide rectangle, or a straight level line, drawn across most of a column
    for (const r of t.matchAll(/(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+re\b/g)) if (Math.abs(Number(r[4])) <= 2.5 && Math.abs(Number(r[3])) >= 150) rules++;
    for (const r of t.matchAll(/(-?[\d.]+)\s+(-?[\d.]+)\s+m\s+(-?[\d.]+)\s+(-?[\d.]+)\s+l\b/g)) if (Math.abs(Number(r[2]) - Number(r[4])) < 0.6 && Math.abs(Number(r[3]) - Number(r[1])) >= 150) rules++;
  }
  return { fonts: [...new Set(fonts.filter(Boolean))], rules };
}
// ---------------------------------------------------------------- what a Word file says about its fonts, bullets and columns
function docxExtras(buf) {
  const parts = unzip(buf, n => /^word\/(?:document|styles|numbering)\.xml$|^word\/theme\/theme\d*\.xml$/.test(n));
  const doc = parts.get('word/document.xml') || ''; const st = parts.get('word/styles.xml') || '';
  const theme = [...parts].find(([n]) => /theme/.test(n))?.[1] || '';
  const minor = theme.match(/<a:minorFont>[\s\S]*?<a:latin typeface="([^"]*)"/)?.[1] || ''; const major = theme.match(/<a:majorFont>[\s\S]*?<a:latin typeface="([^"]*)"/)?.[1] || '';
  const def = st.match(/<w:rPrDefault>[\s\S]*?<\/w:rPrDefault>/)?.[0] || '';
  const fontOf = x => x.match(/w:ascii="([^"]+)"/)?.[1] || (/w:asciiTheme="major/.test(x) ? major : /w:asciiTheme="minor/.test(x) ? minor : '');
  const base = fontOf(def.match(/<w:rFonts [^>]*>/)?.[0] || '') || minor;
  const runs = [...doc.matchAll(/<w:rFonts [^>]*>/g)].map(r => fontOf(r[0])).filter(Boolean);
  const bodyFont = majority(runs, 3) || base;
  const signs = [];
  for (const lvl of (parts.get('word/numbering.xml') || '').matchAll(/<w:lvl w:ilvl="0"[\s\S]*?<\/w:lvl>/g)) if (/<w:numFmt w:val="bullet"/.test(lvl[0])) signs.push(markKind(lvl[0].match(/<w:lvlText w:val="([^"]*)"/)?.[1] || ''));
  const cols = Number(doc.match(/<w:cols [^>]*w:num="(\d+)"/)?.[1] || 1);
  // a table used for layout: a row of two or more cells that each hold several paragraphs
  let layoutTable = false;
  for (const row of doc.matchAll(/<w:tr[\s>][\s\S]*?<\/w:tr>/g)) { const cells = [...row[0].matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].filter(c => (c[0].match(/<w:p[\s>]/g) || []).length >= 3); if (cells.length >= 2) { layoutTable = true; break; } }
  return { fonts: [bodyFont].filter(Boolean), signs: signs.filter(Boolean), oneColumn: cols < 2 && !layoutTable };
}

/**
 * Read a template file. Returns { kind: 'pdf'|'docx', layout, text } where layout is
 * { sections: [{ name, kind }], oneColumn, headerLinks: ['linkedin'|'github'|'site'], heading: { caps, bold, rule },
 *   bullet: 'dot'|'dash'|'square'|'arrow'|'circle'|'check'|'none', font: 'serif'|'sans', headerLines }.
 */
export function readTemplate(buf, filename = '') {
  const head = buf.subarray(0, 5).toString('latin1');
  if (!head.startsWith('%PDF') && !head.startsWith('PK')) throw new Error('Choose a PDF or a Word (.docx) file.');
  const doc = readDoc(buf, filename);
  const L = doc.lines;
  const looks = l => `${l.bold ? 'b' : ''}${Math.round((l.size || 0) * 2)}${/^[^a-z]*[A-Z][^a-z]*$/.test(l.t) ? 'C' : ''}`;
  const short = l => !l.bullet && l.t.length <= 46 && l.t.split(/\s+/).length <= 6 && !/\d{3,}|@|https?:/.test(l.t);
  const known = L.map((l, i) => (i > 0 && short(l) ? headingOf(l.t) : null));
  // a heading with words we have no name for still counts when it looks exactly like two or more known ones
  const lookCount = new Map(); L.forEach((l, i) => { if (known[i]) lookCount.set(looks(l), (lookCount.get(looks(l)) || 0) + 1); });
  const heads = [];
  L.forEach((l, i) => {
    let kind = known[i];
    if (!kind && i > 0 && short(l) && (lookCount.get(looks(l)) || 0) >= 2 && /[A-Za-z]/.test(l.t) && (l.bold || /^[^a-z]*$/.test(l.t))) kind = 'other';
    if (kind) heads.push({ i, l, kind: kind === 'summary' ? 'summary' : kind });
  });
  const sections = heads.map(h => ({ name: h.l.t.replace(/[:\s]+$/, '').replace(/\s+/g, ' ').trim().slice(0, 60), kind: h.kind }));
  const first = heads.length ? heads[0].i : Math.min(L.length, 4);
  // the header: the lines above the first heading
  const headLinks = [];
  for (const l of L.slice(0, first)) for (const u of [...(l.links || []), ...(l.t.match(/\bhttps?:\/\/\S+|\b(?:www\.)?(?:linkedin|github)\.com\/\S+|\bwww\.\S+/gi) || [])]) { const k = linkKind(u); if (k && !headLinks.includes(k)) headLinks.push(k); }
  // words standing for links ("LinkedIn | GitHub") whose addresses sit in the file's link list
  for (const l of L.slice(0, first)) for (const [w, k] of [[/\blinkedin\b/i, 'linkedin'], [/\bgithub\b/i, 'github'], [/\b(?:portfolio|website)\b/i, 'site']]) if (w.test(l.t) && !headLinks.includes(k) && doc.links.some(u => linkKind(u) === k)) headLinks.push(k);
  const hl = heads.map(h => h.l);
  const caps = hl.length ? hl.filter(l => /^[^a-z]*[A-Z][^a-z]*$/.test(l.t)).length * 2 > hl.length : true;
  const bold = hl.length ? hl.filter(l => l.bold).length * 2 >= hl.length : true;
  const bullets = L.filter(l => l.bullet);
  let font = '', rule = false, oneColumn = true, signs = bullets.map(l => markKind(l.mark)).filter(Boolean);
  if (doc.kind === 'pdf') {
    const x = pdfExtras(buf); font = majority(x.fonts.map(fontClass)) || 'sans';
    rule = hl.length > 0 && x.rules >= Math.max(2, Math.ceil(hl.length * 0.6));
    // a second column: several long lines that start right of the page's middle third
    const xs = L.map(l => l.x).filter(v => typeof v === 'number'); const left = xs.length ? Math.min(...xs) : 0;
    oneColumn = L.filter(l => typeof l.x === 'number' && l.x - left > 200 && l.t.length >= 22).length < 5;
  } else {
    const x = docxExtras(buf); font = fontClass(x.fonts[0] || '') || 'sans';
    rule = hl.length > 0 && hl.filter(l => l.rule).length * 2 >= hl.length;
    oneColumn = x.oneColumn; if (!signs.length) signs = x.signs;
  }
  const bullet = bullets.length ? majority(signs) || 'dot' : 'none';
  const layout = { sections, oneColumn, headerLinks: headLinks.slice(0, 3), heading: { caps, bold, rule }, bullet, font, headerLines: first };
  let facts = null; try { facts = doc.kind === 'pdf' ? measurePdf(buf, doc, layout) : measureDocx(buf); } catch { }
  return { kind: doc.kind, layout, facts, text: doc.text.slice(0, 40000), lines: L.map(l => l.t) };
}

const BULLET_WORDS = { dot: 'round bullets', dash: 'dashes', square: 'square bullets', arrow: 'arrow bullets', circle: 'open circles', check: 'ticks', none: 'no bullets' };
const LINK_WORDS = { linkedin: 'LinkedIn', github: 'GitHub', site: 'own site' };
/** The layout in plain words, as the person and the agent see it. */
export function describeLayout(L) {
  if (!L) return '';
  const h = L.heading || {};
  const look = [h.caps ? 'in capitals' : 'not in capitals', h.bold ? 'bold' : 'not bold', h.rule ? 'with a rule under them' : 'with no rule under them'].join(', ');
  return [`Sections: ${L.sections.length ? L.sections.map(s => s.name).join(', ') : 'none found, so Lookout\'s own order is used'}.`,
    `Headings ${look}.`, `${BULLET_WORDS[L.bullet] ? BULLET_WORDS[L.bullet][0].toUpperCase() + BULLET_WORDS[L.bullet].slice(1) : 'Round bullets'}.`, `${L.font === 'serif' ? 'Serif' : 'Sans-serif'} type.`,
    `Header links: ${L.headerLinks?.length ? L.headerLinks.map(k => LINK_WORDS[k] || k).join(', ') : 'none'}.`,
    L.oneColumn ? 'One column.' : 'More than one column: the CV is still made in one column.'].join(' ');
}

// ---------------------------------------------------------------- what can be measured, for the agent to match
const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
const PAPER = [['A4', 595.28, 841.89], ['Letter', 612, 792], ['Legal', 612, 1008], ['A5', 419.53, 595.28]];
const paperName = (w, h) => PAPER.find(([, a, b]) => Math.abs(a - w) < 3 && Math.abs(b - h) < 3)?.[0] || 'custom';
const hex = (r, g, b) => `#${[r, g, b].map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('')}`;
const top = (m, n = 8) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n);

/** A PDF template, measured from its text layer and drawing: page size, margins, sizes per kind of line, fonts, colours, columns. */
function measurePdf(buf, doc, layout) {
  const size = pdfPageSize(buf); const L = doc.lines.filter(l => typeof l.y === 'number' && (l.page || 1) === 1);
  const xs = L.map(l => l.x), x1s = L.map(l => l.x1 ?? l.x), ys = L.map(l => l.y);
  const margins = L.length ? { leftPt: round(Math.min(...xs)), rightPt: round(size.widthPt - Math.max(...x1s)), topPt: round(size.heightPt - Math.max(...L.map(l => l.y + (l.size || 10)))), bottomPt: round(Math.min(...ys)) } : null;
  const heads = new Set(layout.sections.map(s => s.name));
  const kindOf = (l, i) => (i === 0 ? 'name' : heads.has(l.t.replace(/[:\s]+$/, '').trim()) ? 'heading' : l.bullet ? 'bullet' : 'text');
  const sizes = {}; doc.lines.forEach((l, i) => { const k = kindOf(l, i); (sizes[k] ||= new Map()).set(round(l.size || 0), ((sizes[k].get(round(l.size || 0))) || 0) + 1); });
  const x = pdfExtrasAll(buf);
  // columns: where lines start, grouped to 6 pt; a start used by several long lines far from the left margin is a column
  const starts = new Map(); for (const l of L) if (l.t.length >= 12) { const k = Math.round(l.x / 6) * 6; starts.set(k, (starts.get(k) || 0) + 1); }
  const lefts = top(starts, 6).filter(([, n]) => n >= 3).map(([k]) => k).sort((a, b) => a - b);
  const cols = lefts.filter((v, i) => i === 0 || v - lefts[i - 1] > 120);
  return { page: { size: paperName(size.widthPt, size.heightPt), widthPt: round(size.widthPt), heightPt: round(size.heightPt), pages: pdfPages(buf) || 1 },
    marginsApprox: margins, sizesPt: Object.fromEntries(Object.entries(sizes).map(([k, m]) => [k, top(m, 3).map(([s]) => s)])),
    fonts: x.fonts, colors: x.colors, columnsStartPt: cols.length > 1 ? cols : [cols[0] ?? null].filter(v => v !== null), shapes: { thinRules: x.rules, filledBoxes: x.boxes },
    note: 'Measured from the PDF: sizes in points; text colours are the fill colours its drawing sets; a filled box is a coloured band or a sidebar.' };
}
function pdfExtrasAll(buf) {
  const s = buf.toString('latin1'); const texts = []; let total = 0; const re = /stream\r?\n/g; let m;
  while ((m = re.exec(s)) && total < 30e6) {
    const start = m.index + m[0].length; const end = s.indexOf('endstream', start); if (end < 0) break;
    const dict = s.slice(Math.max(0, m.index - 400), m.index);
    if (/\/FlateDecode/.test(dict.slice(dict.lastIndexOf('<<')))) { try { const d = zlib.inflateSync(buf.subarray(start, end), { maxOutputLength: 8e6 }).toString('latin1'); total += d.length; texts.push(d); } catch { } }
    else texts.push(s.slice(start, end));
    re.lastIndex = end;
  }
  const colors = new Map(); let boxes = 0;
  for (const t of [s, ...texts]) {
    for (const c of t.matchAll(/(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(rg|RG)\b/g)) { const h = hex(+c[1], +c[2], +c[3]); colors.set(h, (colors.get(h) || 0) + 1); }
    for (const c of t.matchAll(/(-?[\d.]+)\s+(g|G)\b/g)) { const v = Number(c[1]); if (v >= 0 && v <= 1) { const h = hex(v, v, v); colors.set(h, (colors.get(h) || 0) + 1); } }
    for (const r of t.matchAll(/(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+re\s+f\b/g)) if (Math.abs(+r[3]) > 20 && Math.abs(+r[4]) > 8 && Math.abs(+r[3]) < 590) boxes++;
  }
  const base = pdfExtras(buf);
  return { fonts: base.fonts, rules: base.rules, boxes, colors: top(colors, 10).map(([c]) => c) };
}
/** A Word template, measured from its XML: page size and margins, columns, fonts and sizes of body and headings, colours. */
function measureDocx(buf) {
  const parts = unzip(buf, n => /^word\/(?:document|styles)\.xml$|^docProps\/app\.xml$|^word\/theme\/theme\d*\.xml$/.test(n));
  const doc = parts.get('word/document.xml') || ''; const st = parts.get('word/styles.xml') || '';
  const tw = v => (v ? round(Number(v) / 20) : null);
  const sect = doc.match(/<w:sectPr[\s\S]*?<\/w:sectPr>/g)?.pop() || '';
  const pg = sect.match(/<w:pgSz ([^>]*)\/>/)?.[1] || ''; const mar = sect.match(/<w:pgMar ([^>]*)\/>/)?.[1] || '';
  const a = (s, k) => s.match(new RegExp(`w:${k}="([^"]*)"`))?.[1];
  const w = tw(a(pg, 'w')) || 612, h = tw(a(pg, 'h')) || 792;
  const styleOf = id => st.match(new RegExp(`<w:style [^>]*w:styleId="${id}"[\\s\\S]*?<\\/w:style>`))?.[0] || '';
  const fontIn = x => x.match(/w:ascii="([^"]+)"/)?.[1] || ''; const sizeIn = x => (x.match(/<w:sz w:val="(\d+)"/) ? Number(x.match(/<w:sz w:val="(\d+)"/)[1]) / 2 : null);
  const def = st.match(/<w:docDefaults>[\s\S]*?<\/w:docDefaults>/)?.[0] || '';
  const theme = [...parts].find(([n]) => /theme/.test(n))?.[1] || ''; const minor = theme.match(/<a:minorFont>[\s\S]*?<a:latin typeface="([^"]*)"/)?.[1] || ''; const major = theme.match(/<a:majorFont>[\s\S]*?<a:latin typeface="([^"]*)"/)?.[1] || '';
  const colors = new Map(); for (const c of (doc + st).matchAll(/<w:color w:val="([0-9A-Fa-f]{6})"/g)) colors.set(`#${c[1].toLowerCase()}`, (colors.get(`#${c[1].toLowerCase()}`) || 0) + 1);
  const fills = new Map(); for (const c of doc.matchAll(/<w:shd [^>]*w:fill="([0-9A-Fa-f]{6})"/g)) fills.set(`#${c[1].toLowerCase()}`, (fills.get(`#${c[1].toLowerCase()}`) || 0) + 1);
  const runFonts = new Map(); for (const r of doc.matchAll(/<w:rFonts [^>]*w:ascii="([^"]+)"/g)) runFonts.set(r[1], (runFonts.get(r[1]) || 0) + 1);
  const pages = Number((parts.get('docProps/app.xml') || '').match(/<Pages>(\d+)<\/Pages>/)?.[1] || 0) || null;
  return { page: { size: paperName(w, h), widthPt: w, heightPt: h, pages },
    marginsPt: mar ? { topPt: tw(a(mar, 'top')), rightPt: tw(a(mar, 'right')), bottomPt: tw(a(mar, 'bottom')), leftPt: tw(a(mar, 'left')) } : null,
    columns: { count: Number(sect.match(/<w:cols [^>]*w:num="(\d+)"/)?.[1] || 1), spacePt: tw(sect.match(/<w:cols [^>]*w:space="(\d+)"/)?.[1]) },
    tables: (doc.match(/<w:tbl>/g) || []).length,
    fonts: { body: fontIn(def) || minor || null, headings: fontIn(styleOf('Heading1')) || major || null, inRuns: top(runFonts, 5).map(([f]) => f) },
    sizesPt: { body: sizeIn(def), heading1: sizeIn(styleOf('Heading1')), heading2: sizeIn(styleOf('Heading2')), title: sizeIn(styleOf('Title')) },
    colors: top(colors, 10).map(([c]) => c), fills: top(fills, 6).map(([c]) => c),
    note: 'Read from the Word file\'s settings: sizes in points. Lookout cannot draw a Word file\'s pages; open it from its path if your tools can.' };
}

/**
 * The template's storage and its route on the person's own page: GET /api/cv-template (name, date and layout),
 * POST /api/cv-template?name=<file> (the file's bytes), DELETE /api/cv-template. One template per profile.
 * d: { DATA_DIR, profileId: () => id, json, rawBody, log, browser: () => ({ openBrowser, pickBrowser, choice }) }
 */
export function cvTemplateService(d) {
  const dir = path.join(d.DATA_DIR, 'cv-template');
  const safe = id => String(id || 'p').replace(/[^\w-]/g, '_').slice(0, 60) || 'p';
  const metaFile = pid => path.join(dir, `${safe(pid)}.json`);
  const cache = new Map();
  async function get(pid) {
    if (cache.has(pid)) return cache.get(pid);
    let v = null; try { v = JSON.parse(await fs.readFile(metaFile(pid), 'utf8')); } catch { }
    cache.set(pid, v); return v;
  }
  async function remove(pid) {
    for (const f of await fs.readdir(dir).catch(() => [])) if (f.startsWith(`${safe(pid)}.`) || f.startsWith(`${safe(pid)}-page`)) await fs.rm(path.join(dir, f), { force: true }).catch(() => { });
    cache.set(pid, null);
  }
  /** Pictures of a PDF template's pages, made once and kept beside it. Returns their paths ([] for a Word file or with no browser). */
  const drawing = new Map();
  function pictures(pid) {
    if (!drawing.has(pid)) drawing.set(pid, draw(pid).finally(() => drawing.delete(pid)));
    return drawing.get(pid);
  }
  async function draw(pid) {
    const rec = await get(pid); if (!rec || rec.kind !== 'pdf') return [];
    const have = (rec.pictures || []).filter(p => existsSync(p));
    if (have.length) return have;
    const file = path.join(dir, `${safe(pid)}.pdf`); const buf = await fs.readFile(file).catch(() => null); if (!buf || !d.browser) return [];
    const shots = await pdfPictures(file, buf, d.browser()).catch(e => { d.log?.(`cv template: no page pictures (${e.message})`); return []; });
    if (cache.get(pid) !== rec) return []; // removed or replaced while it was drawn
    const paths = [];
    for (const [i, png] of shots.entries()) { const p = path.join(dir, `${safe(pid)}-page${i + 1}.png`); await fs.writeFile(p, png); paths.push(p); }
    rec.pictures = paths; await fs.writeFile(metaFile(pid), JSON.stringify(rec)).catch(() => { });
    return paths;
  }
  async function put(pid, buf, name) {
    const r = readTemplate(buf, name); const ext = r.kind === 'pdf' ? 'pdf' : 'docx';
    await fs.mkdir(dir, { recursive: true }); await remove(pid);
    const file = path.join(dir, `${safe(pid)}.${ext}`); await fs.writeFile(file, buf);
    const rec = { file: String(name || `template.${ext}`).replace(/[\\/]/g, '_').slice(0, 120), path: file, at: new Date().toISOString(), kind: r.kind, bytes: buf.length, layout: r.layout, facts: r.facts, text: r.text };
    await fs.writeFile(metaFile(pid), JSON.stringify(rec));
    cache.set(pid, rec);
    pictures(pid).catch(() => { }); // drawn in the background; get_cv_template waits for them if they are not there yet
    return rec;
  }
  const publicOf = rec => (rec ? { file: rec.file, at: rec.at, kind: rec.kind } : null);
  async function route(req, res, m, p, url) {
    if (p !== '/api/cv-template') return false;
    const pid = d.profileId();
    if (m === 'GET') return d.json(res, 200, { template: publicOf(await get(pid)) }), true;
    if (m === 'DELETE') { await remove(pid); return d.json(res, 200, { template: null }), true; }
    if (m === 'POST') {
      try {
        const buf = await d.rawBody(req); const name = String(url.searchParams.get('name') || '').trim().slice(0, 120);
        if (!buf.length) return d.json(res, 400, { error: 'That file is empty.' }), true;
        const rec = await put(pid, buf, name);
        d.log?.(`cv template: read ${rec.kind}, ${rec.layout.sections.length} sections`);
        return d.json(res, 200, { template: publicOf(rec) }), true;
      } catch (e) { return d.json(res, 400, { error: e.message || 'That file could not be read.' }), true; }
    }
    return d.json(res, 405, { error: 'Not allowed.' }), true;
  }
  return { get, put, remove, route, publicOf, pictures };
}
