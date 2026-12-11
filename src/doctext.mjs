// A résumé file -> its lines, each with what the page shows about it: how big the type is, whether it is bold,
// where it starts, whether it is a list item, and where a wide gap splits it into columns.
// Reads PDF (text-based, not scans), Word .docx, and plain text. No libraries, nothing is uploaded anywhere.
//
// Why positions matter: a PDF does not store words, it stores glyphs placed at coordinates. Whether two runs of
// glyphs are one word or two can only be told from the gap between them, which needs each font's glyph widths.
import zlib from 'node:zlib';
import { decodeEntities } from './util.mjs';

const INFLATE_MAX = 40e6; // the most the packed parts of an uploaded file may unpack to

/** @returns {{ lines: { t, cols, bullet, bold, size, x, sp, page, style, links? }[], links: string[], text: string, kind: 'pdf'|'docx'|'text' }}
 * A line's links are the file's hyperlinks that sit on it; the doc's links are all of them, placed or not. */
export function readDoc(buf, filename = '') {
  const head = buf.subarray(0, 5).toString('latin1');
  if (head.startsWith('%PDF')) return finish(pdfDoc(buf), 'pdf');
  if (head.startsWith('PK')) return finish(docxDoc(buf), 'docx');
  if (/\.(doc|rtf|odt|pages)$/i.test(filename) || buf.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))) throw new Error('That format is not supported. Save the résumé as PDF or .docx, or paste its text.');
  return textDoc(buf.toString('utf8'));
}
/** Pasted or plain text: lines with nothing known about how they looked. */
export function textDoc(text) {
  const lines = []; let sp = false;
  const rows = String(text).replace(/\r/g, '').split('\n');
  // Markdown, where a résumé is kept as text: "# Name" and "## Education" are headings, a line of === or ---
  // under a line makes it one, and ** or ` around words is only emphasis.
  const md = rows.filter(r => /^#{1,4} \S/.test(r) || /\*\*[^*]+\*\*/.test(r)).length >= 2;
  rows.forEach((raw0, i) => {
    let raw = raw0; if (!raw.trim()) { sp = true; return; }
    const l = { t: '', sp };
    if (md) {
      const h = raw.match(/^(#{1,4}) +(.*?)\s*#*$/); const under = rows[i + 1] && /^(?:={3,}|-{3,})\s*$/.test(rows[i + 1]) && raw.trim().length <= 60;
      if (h) { raw = h[2]; l.size = h[1].length === 1 ? 20 : 14; l.bold = true; if (h[1].length > 1) l.style = 'heading'; }
      else if (under) { l.size = /^=/.test(rows[i + 1]) ? 20 : 14; l.bold = true; if (!/^=/.test(rows[i + 1])) l.style = 'heading'; }
      else l.size = 10;
      raw = raw.replace(/^\s*>\s?/, '').replace(/^\s*:\s+/, '').replace(/(\*\*|__|`)(.+?)\1/g, '$2').replace(/(?<![\w*])[*_]([^*_\n]+)[*_](?![\w*])/g, '$1').replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '$1 $2').replace(/\\$/, '');
      if (!raw.trim()) { sp = true; return; }
    }
    // three or more spaces between words is a column gap, as a tab is (a table typed or pasted with spaces)
    l.t = raw.replace(/(\S) {3,}(?=\S)/g, '$1\t').replace(/\t+/g, '\t'); lines.push(l); sp = false;
  });
  return finish({ lines, links: [] }, 'text');
}

// Glyphs that fonts use for list bullets, including the private-use ones from Symbol and Wingdings.
const BULLETS = /[●◦‣▪▫➢∙○■□⁃⦿◆◇▸▹►▶➤➔❖✓✔★☆◩♦♠⋄∘]/g;
const clean = s => String(s).normalize('NFKC').replace(/[​‌‍­﻿]/g, '').replace(BULLETS, '•').replace(/[-]/g, '').replace(/[   -  　]+/g, ' ');
const BULLET_AT = /^\s*(?:[•·▪◦●‣➢*∗»›]|[-–—](?=\s))\s*/;

// A list can be marked with any small sign: an arrow, a triangle, a Greek letter, Word's "o". One that opens three
// or more lines of a file is that file's bullet.
const OWN_MARK = /^([^\sA-Za-z0-9À-ɏ"'“‘(\[{<#@&$€£¥%.,;:!?\\/]|o)[ \t]+(?=\S)/;
function finish(doc, kind) {
  const lines = []; let sp = false;
  const marks = new Map(); for (const l of doc.lines) { const m = clean(l.t).trim().match(OWN_MARK); if (m) marks.set(m[1], (marks.get(m[1]) || 0) + 1); }
  const own = new Set([...marks].filter(([, n]) => n >= 3).map(([c]) => c));
  for (const l of doc.lines) {
    // a row of underscores, dashes or dots drawn as a rule: "EDUCATION______________"
    let t = clean(l.t).replace(/[_=\-–—.·]{4,}/g, m => (/^[.·]+$/.test(m) ? ' \t ' : ' ')).replace(/ *\t[ \t]*/g, '\t').replace(/^\t+|\t+$/g, '').trim();
    if (!t || /^[•|\s]+$/.test(t)) { sp = sp || !t; continue; }
    const glyph = String(l.t).normalize('NFKC').trim()[0] || ''; // the list sign as the file drew it (src/cvtemplate.mjs reads it)
    const mark = t.match(OWN_MARK); if (mark && own.has(mark[1])) t = '• ' + t.slice(mark[0].length);
    const bullet = !!l.bullet || BULLET_AT.test(t);
    if (bullet) t = '• ' + t.replace(BULLET_AT, '').replace(/^\t+/, '');
    const cols = t.split('\t').map(c => c.trim()).filter(Boolean);
    // links: the file's own hyperlinks drawn over this line (a PDF link's box, a Word paragraph's link)
    const hl = [...new Set((l.links || []).map(u => String(u).trim()).filter(u => /^https?:\/\//i.test(u)))];
    lines.push({ t: cols.join(' '), cols, bullet, bold: !!l.bold, size: l.size || 0, x: l.x ?? null, sp: !!(sp || l.sp), page: l.page || 0, style: l.style || '', ...(hl.length ? { links: hl } : {}), ...(bullet && glyph && !/[\p{L}\p{N}]/u.test(glyph) ? { mark: glyph } : {}), ...(l.rule ? { rule: true } : {}), ...(typeof l.v === 'number' ? { y: l.v } : {}), ...(typeof l.x1 === 'number' ? { x1: Math.max(l.x1, l.x1Last ?? -Infinity) } : {}) });
    sp = false;
  }
  // every hyperlink in the file, placed or not (200: a bound against a runaway file, not a limit anyone meets)
  const links = [...new Set([...lines.flatMap(l => l.links || []), ...(doc.links || []).map(u => String(u).trim())].filter(u => /^https?:\/\//i.test(u)))].slice(0, 200);
  return { lines, links, text: lines.map(l => l.t).join('\n'), kind };
}

// ─────────────────────────────────────────────────────────────── .docx: a zip of XML parts
/** The parts of a zip (a .docx) whose names `want` accepts, as text. Also used by src/cvtemplate.mjs. */
export function unzip(buf, want) {
  let eocd = -1; for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('That file is not a readable .docx.');
  let p = buf.readUInt32LE(eocd + 16); const n = buf.readUInt16LE(eocd + 10); const out = new Map(); let total = 0;
  for (let i = 0; i < n && p + 46 <= buf.length && buf.readUInt32LE(p) === 0x02014b50; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28), extra = buf.readUInt16LE(p + 30), comment = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8').replace(/\\/g, '/');
    if (want(name) && local + 30 <= buf.length) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const raw = buf.subarray(start, start + csize);
      try {
        const data = method === 0 ? raw : zlib.inflateRawSync(raw, { maxOutputLength: INFLATE_MAX });
        total += data.length; if (total > INFLATE_MAX) throw Object.assign(new Error('too large'), { code: 'ERR_BUFFER_TOO_LARGE' });
        out.set(name, data.toString('utf8'));
      } catch (e) {
        if (e.code === 'ERR_BUFFER_TOO_LARGE') throw new Error('That .docx unpacks to more than 40 MB of text, which is not a résumé.');
        if (name === 'word/document.xml') throw new Error('That file is not a readable .docx.');
      }
    }
    p += 46 + nameLen + extra + comment;
  }
  return out;
}
const attr = (attrs, name) => attrs.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`))?.[1];
const off = v => v === '0' || v === 'false' || v === 'none';

function docxDoc(buf) {
  const parts = unzip(buf, n => /^word\/(?:document|styles|header\d*)\.xml$|^word\/_rels\/(?:document|header\d*)\.xml\.rels$/.test(n));
  const main = parts.get('word/document.xml'); if (!main) throw new Error('That .docx has no document text in it.');
  // styles: what a named paragraph or character style says about weight, size and lists
  const styles = new Map(); let defSize = 22;
  const sx = parts.get('word/styles.xml') || '';
  const dd = sx.match(/<w:rPrDefault>[\s\S]*?<\/w:rPrDefault>/)?.[0]; if (dd) defSize = Number(attr(dd.match(/<w:sz ([^>]*)\/>/)?.[1] || '', 'w:val')) || 22;
  for (const m of sx.matchAll(/<w:style ([^>]*)>([\s\S]*?)<\/w:style>/g)) {
    const body = m[2]; const b = body.match(/<w:b(?: ([^>]*))?\/>/);
    styles.set(attr(m[1], 'w:styleId') || '', {
      name: attr(body.match(/<w:name ([^>]*)\/>/)?.[1] || '', 'w:val') || '', based: attr(body.match(/<w:basedOn ([^>]*)\/>/)?.[1] || '', 'w:val') || '',
      bold: b ? !off(attr(b[1] || '', 'w:val')) : null, size: Number(attr(body.match(/<w:sz ([^>]*)\/>/)?.[1] || '', 'w:val')) || null,
      caps: /<w:caps(?: [^>]*)?\/>/.test(body) && !/<w:caps w:val="(?:0|false)"/.test(body) ? true : null,
      list: /<w:numPr>/.test(body) ? !/<w:numId w:val="0"\/>/.test(body) : null,
    });
  }
  const style = (id, key, hops = 0) => { const s = styles.get(id); if (!s || hops > 8) return null; return s[key] ?? style(s.based, key, hops + 1); };
  const styleName = id => { const s = styles.get(id); return s ? `${s.name} ${style(id, 'based') || ''}` : id || ''; };

  const out = []; const links = [];
  // each part's hyperlinks by id (the document and every page header have their own list)
  const relsOf = part => {
    const map = new Map();
    for (const m of (parts.get(part.replace(/^word\/(.*)$/, 'word/_rels/$1.rels')) || '').matchAll(/<Relationship ([^>]*)\/?>/g)) if (/hyperlink/i.test(attr(m[1], 'Type') || '') && attr(m[1], 'TargetMode') === 'External') { const u = decodeEntities(attr(m[1], 'Target') || ''); map.set(attr(m[1], 'Id') || '', u); links.push(u); }
    return map;
  };

  // rels: the part's hyperlinks by id. A run inside <w:hyperlink r:id> links to that address; so does the text of
  // a HYPERLINK field ({ HYPERLINK "https://…" }). Each line keeps the links that sit on it.
  const walk = (xml, sink, rels = new Map()) => {
    const paras = []; const tables = []; // open paragraphs (text boxes nest them), open tables
    let run = null, inPPr = false, inRPr = false, inT = false, inInstr = false, skip = 0; const hyper = [];
    const emit = line => { const tb = tables[tables.length - 1]; if (tb?.cell) tb.cell.push(line); else sink.push(line); };
    const closePara = p => {
      const pBold = style(p.style, 'bold'), pSize = style(p.style, 'size'), pCaps = style(p.style, 'caps');
      const bullet = p.num ?? style(p.style, 'list') ?? false; const name = styleName(p.style);
      let first = true;
      for (const segs of p.rows) {
        let t = '', chars = 0, boldChars = 0; const sizes = new Map();
        for (const s of segs) {
          const caps = s.caps ?? style(s.rstyle, 'caps') ?? pCaps; const txt = caps ? s.t.toUpperCase() : s.t; t += txt;
          const n = txt.replace(/\s/g, '').length; chars += n; if (s.b ?? style(s.rstyle, 'bold') ?? pBold) boldChars += n;
          const sz = s.sz ?? style(s.rstyle, 'size') ?? pSize ?? defSize; sizes.set(sz, (sizes.get(sz) || 0) + n);
        }
        const size = ([...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] || defSize) / 2;
        const own = [...new Set(segs.map(s => s.link).filter(Boolean))];
        emit({ t, bold: chars > 0 && boldChars >= chars * 0.75, size, bullet: bullet && first && !!t.trim(), x: p.indent, sp: !t.trim(), style: /heading|title|section/i.test(name) ? 'heading' : '', rule: p.rule, ...(own.length ? { links: own } : {}) });
        if (t.trim()) first = false;
      }
    };
    for (const m of xml.matchAll(/<(\/?)([\w:.-]+)((?:"[^"]*"|[^>"])*?)(\/?)>|([^<]+)/g)) {
      if (m[5] !== undefined) {
        if (inT && !skip) { const p = paras[paras.length - 1]; if (p && run) p.rows[p.rows.length - 1].push({ ...run, t: decodeEntities(m[5]), link: hyper[hyper.length - 1] || '' }); }
        else if (inInstr && !skip) { // a field's instructions: a HYPERLINK field links the text that follows it
          const p = paras[paras.length - 1];
          if (p && run) { p.instr = (p.instr || '') + decodeEntities(m[5]); const found = [...p.instr.matchAll(/HYPERLINK\s+"([^"]+)"/g)].map(x => x[1].trim()); for (const u of found.slice(p.instrN || 0)) { if (/^https?:\/\//i.test(u)) { p.rows[p.rows.length - 1].push({ ...run, t: '', link: u }); links.push(u); } } p.instrN = found.length; }
        }
        continue;
      }
      const close = m[1] === '/', tag = m[2], attrs = m[3], self = m[4] === '/';
      if (tag === 'mc:Fallback' || tag === 'w:del' || tag === 'w:moveFrom') { if (!self) skip += close ? -1 : 1; continue; } // a second copy of a text box; deleted text
      if (skip) continue;
      if (tag === 'w:p') { if (close) { const p = paras.pop(); if (p) closePara(p); } else if (!self) paras.push({ rows: [[]], style: '', num: null, indent: 0, rule: false }); else emit({ t: '', sp: true }); continue; }
      if (tag === 'w:tbl') { if (close) tables.pop(); else tables.push({ cell: null, row: null }); continue; }
      const tb = tables[tables.length - 1];
      if (tag === 'w:tr' && tb) {
        if (!close) { tb.row = []; continue; }
        const cells = (tb.row || []).map(c => c.filter(l => l.t && l.t.trim())); tb.row = null; tb.cell = null;
        // a row whose cells each hold one line is one line ("Title | Dates"); otherwise the cells follow each other
        const one = cells.filter(c => c.length);
        if (one.length > 1 && one.every(c => c.length === 1)) { const own = [...new Set(one.flatMap(c => c[0].links || []))]; emit({ ...one[0][0], t: one.map(c => c[0].t.trim()).join('\t'), bold: one.every(c => c[0].bold), ...(own.length ? { links: own } : {}) }); }
        else for (const c of cells) for (const l of c) emit(l);
        continue;
      }
      if (tag === 'w:tc' && tb) { if (close) tb.cell = null; else if (tb.row) { tb.cell = []; tb.row.push(tb.cell); } continue; }
      const p = paras[paras.length - 1]; if (!p) continue;
      if (tag === 'w:pPr') { inPPr = !close && !self; continue; }
      if (tag === 'w:rPr') { inRPr = !close && !self; continue; }
      if (inPPr && !inRPr) {
        if (tag === 'w:pStyle') p.style = attr(attrs, 'w:val') || '';
        else if (tag === 'w:numId') p.num = attr(attrs, 'w:val') !== '0';
        else if (tag === 'w:ind') p.indent = Number(attr(attrs, 'w:left') ?? attr(attrs, 'w:start')) / 20 || 0;
        else if (tag === 'w:bottom' || tag === 'w:top') p.rule = true;
        continue;
      }
      if (tag === 'w:hyperlink') { if (close) hyper.pop(); else if (!self) hyper.push(rels.get(attr(attrs, 'r:id') || '') || ''); continue; }
      if (tag === 'w:r') { run = close ? null : { b: null, sz: null, caps: null, rstyle: '' }; continue; }
      if (!run) continue;
      if (inRPr) {
        if (tag === 'w:b') run.b = !off(attr(attrs, 'w:val'));
        else if (tag === 'w:sz') run.sz = Number(attr(attrs, 'w:val')) || null;
        else if (tag === 'w:caps') run.caps = !off(attr(attrs, 'w:val'));
        else if (tag === 'w:rStyle') run.rstyle = attr(attrs, 'w:val') || '';
        continue;
      }
      const row = p.rows[p.rows.length - 1];
      if (tag === 'w:t') inT = !close && !self;
      else if (tag === 'w:instrText') inInstr = !close && !self;
      else if (tag === 'w:tab' || tag === 'w:ptab') row.push({ ...run, t: '\t' });
      else if (tag === 'w:br' || tag === 'w:cr') p.rows.push([]);
      else if (tag === 'w:noBreakHyphen') row.push({ ...run, t: '-' });
      else if (tag === 'w:sym') row.push({ ...run, t: '•' });
    }
    while (paras.length) closePara(paras.pop());
  };
  // the page header often holds the name and contact line; the same header is usually stored more than once
  const seen = new Set();
  for (const [name, xml] of [...parts].filter(([n]) => /^word\/header\d*\.xml$/.test(n)).sort()) { const h = []; walk(xml, h, relsOf(name)); for (const l of h) { const k = l.t.trim(); if (k && !seen.has(k) && !/^(?:page\s*)?\d+(?:\s*(?:of|\/)\s*\d+)?$/i.test(k)) { seen.add(k); out.push(l); } } }
  walk(main, out, relsOf('word/document.xml'));
  return { lines: out, links };
}

// ─────────────────────────────────────────────────────────────── PDF
// Glyph names -> characters, for fonts that say what they draw by name instead of carrying a Unicode table
// (LaTeX output often does). Letters name themselves; accented letters are a letter plus the accent's name.
const GLYPHS = { space: ' ', nbspace: ' ', exclam: '!', quotedbl: '"', numbersign: '#', dollar: '$', percent: '%', ampersand: '&', quotesingle: "'", quoteright: '’', quoteleft: '‘', parenleft: '(', parenright: ')', asterisk: '*', asteriskmath: '*', plus: '+', comma: ',', hyphen: '-', minus: '-', period: '.', slash: '/', fraction: '/', zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', colon: ':', semicolon: ';', less: '<', equal: '=', greater: '>', question: '?', at: '@', bracketleft: '[', backslash: '\\', bracketright: ']', asciicircum: '^', underscore: '_', grave: '`', braceleft: '{', bar: '|', braceright: '}', asciitilde: '~', bullet: '•', openbullet: '◦', periodcentered: '·', endash: '–', emdash: '—', quotedblleft: '“', quotedblright: '”', quotedblbase: '„', quotesinglbase: '‚', ellipsis: '…', fi: 'fi', fl: 'fl', ff: 'ff', ffi: 'ffi', ffl: 'ffl', f_f: 'ff', f_i: 'fi', f_l: 'fl', f_f_i: 'ffi', f_f_l: 'ffl', dotlessi: 'i', dotlessj: 'j', germandbls: 'ß', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', oslash: 'ø', Oslash: 'Ø', lslash: 'ł', Lslash: 'Ł', eth: 'ð', thorn: 'þ', copyright: '©', registered: '®', trademark: '™', degree: '°', section: '§', paragraph: '¶', dagger: '†', daggerdbl: '‡', guillemotleft: '«', guillemotright: '»', guilsinglleft: '‹', guilsinglright: '›', exclamdown: '¡', questiondown: '¿', sterling: '£', yen: '¥', Euro: '€', cent: '¢', multiply: '×', divide: '÷', plusminus: '±', mu: 'µ', sfthyphen: '', arrowright: '→', arrowleft: '←', visiblespace: ' ', acute: '', circumflex: '', tilde: '', dieresis: '', caron: '', breve: '', macron: '', ring: '', cedilla: '', ogonek: '', dotaccent: '', hungarumlaut: '', triangleright: '•', diamond: '•', diamondmath: '•', circle: '•', square: '•', blacksquare: '•', star: '•', checkmark: '•' };
const ACCENTS = { acute: '́', grave: '̀', circumflex: '̂', dieresis: '̈', tilde: '̃', cedilla: '̧', caron: '̌', ring: '̊', macron: '̄', breve: '̆', ogonek: '̨', dotaccent: '̇', hungarumlaut: '̋' };
// TeX's own layout for fonts that give no names at all (Computer Modern text fonts)
const TEX_LOW = ['Γ', 'Δ', 'Θ', 'Λ', 'Ξ', 'Π', 'Σ', 'Υ', 'Φ', 'Ψ', 'Ω', 'ff', 'fi', 'fl', 'ffi', 'ffl', 'i', 'j', '', '', '', '', '', '', '', 'ß', 'æ', 'œ', 'ø', 'Æ', 'Œ', 'Ø'];
const TEX_HIGH = { 0x22: '”', 0x5c: '“', 0x7b: '–', 0x7c: '—', 0x60: '‘', 0x27: '’', 0x3c: '¡', 0x3e: '¿' };
const texChar = code => (code < 32 ? TEX_LOW[code] : TEX_HIGH[code] ?? (code < 127 ? String.fromCharCode(code) : ''));
// TeX's symbol font: the bullet, the upright bar used as a separator, and a few more that turn up in résumés
const TEX_SYM = { 0x00: '-', 0x01: '·', 0x02: '×', 0x03: '*', 0x05: '◦', 0x0e: '◦', 0x0f: '•', 0x20: '←', 0x21: '→', 0x66: '{', 0x67: '}', 0x68: '<', 0x69: '>', 0x6a: '|', 0x6b: '|', 0x6e: '\\', 0x78: '§', 0x79: '†', 0x7a: '‡', 0x7b: '¶', 0x7d: '♦', 0x04: '÷', 0x06: '±', 0x11: '≡', 0x14: '≤', 0x15: '≥', 0x18: '~', 0x19: '≈' };
function glyph(name) {
  if (name in GLYPHS) return GLYPHS[name];
  if (/^[A-Za-z]$/.test(name)) return name;
  const acc = name.match(/^([A-Za-z])(acute|grave|circumflex|dieresis|tilde|cedilla|caron|ring|macron|breve|ogonek|dotaccent|hungarumlaut)$/); if (acc) return (acc[1] + ACCENTS[acc[2]]).normalize('NFC');
  const uni = name.match(/^uni([0-9A-Fa-f]{4})/) || name.match(/^u([0-9A-Fa-f]{4,6})$/); if (uni) { try { return String.fromCodePoint(parseInt(uni[1], 16)); } catch { return ''; } }
  const tex = name.match(/^a(\d{1,3})$/); if (tex) return texChar(Number(tex[1]));
  if (/^(?:g|cid|glyph|index|G)\d+$/.test(name) || name === '.notdef') return '';
  if (name.includes('_')) { const parts = name.split('.')[0].split('_').map(glyph); if (parts.every(p => p !== null)) return parts.join(''); } // a ligature named by its letters: "t_t", "f_f_i"
  const base = name.split('.')[0]; if (base !== name && base) return glyph(base); // "a.sc", "one.oldstyle"
  return null;
}
const WIN1252 = { 128: '€', 130: '‚', 131: 'ƒ', 132: '„', 133: '…', 134: '†', 135: '‡', 136: 'ˆ', 137: '‰', 138: 'Š', 139: '‹', 140: 'Œ', 142: 'Ž', 145: '‘', 146: '’', 147: '“', 148: '”', 149: '•', 150: '–', 151: '—', 152: '˜', 153: '™', 154: 'š', 155: '›', 156: 'œ', 158: 'ž', 159: 'Ÿ', 160: ' ', 173: '' };
const MACROMAN = 'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›fifl‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔ ÒÚÛÙi';
const STANDARD = { 39: '’', 96: '‘', 164: '/', 169: "'", 170: '“', 171: '«', 172: '‹', 173: '›', 174: 'fi', 175: 'fl', 177: '–', 178: '†', 179: '‡', 180: '·', 183: '•', 184: '‚', 185: '„', 186: '”', 187: '»', 188: '…', 208: '—', 225: 'Æ', 233: 'Ø', 234: 'Œ', 241: 'æ', 245: 'i', 249: 'ø', 250: 'œ', 251: 'ß' };
// Widths of the built-in fonts every PDF reader carries, for files that leave them out (codes 32-126, thousandths of the type size)
const W_HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const W_TIMES = [250, 333, 408, 500, 500, 833, 778, 180, 333, 333, 500, 564, 250, 333, 250, 278, 500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 278, 278, 564, 564, 564, 444, 921, 722, 667, 667, 722, 611, 556, 722, 722, 333, 389, 722, 611, 889, 722, 722, 556, 722, 667, 556, 611, 722, 722, 944, 722, 722, 611, 333, 278, 333, 469, 500, 333, 444, 500, 444, 500, 444, 333, 500, 500, 278, 278, 500, 278, 778, 500, 500, 500, 500, 333, 389, 278, 500, 500, 722, 500, 500, 444, 480, 200, 480, 541];

const mul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
const IDENT = [1, 0, 0, 1, 0, 0];

function pdfDoc(buf) {
  const s = buf.toString('latin1');
  if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(s)) throw new Error('That PDF is password-protected. Export an unprotected copy, or paste the text.');
  const objs = new Map(); // id -> { dict, stream? (Buffer) }
  const re = /(\d+)\s+(\d+)\s+obj\b/g; let m;
  while ((m = re.exec(s))) {
    const start = m.index + m[0].length; const end = s.indexOf('endobj', start); if (end < 0) break;
    let body = s.slice(start, end); let stream = null;
    const st = body.match(/stream\r?\n/);
    if (st) {
      const dataStart = start + st.index + st[0].length; const dict = body.slice(0, st.index);
      const len = Number(dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/)?.[1]);
      let dataEnd = Number.isFinite(len) && /^\s*endstream/.test(s.slice(dataStart + len, dataStart + len + 12)) ? dataStart + len : s.indexOf('endstream', dataStart);
      if (dataEnd < 0) dataEnd = end;
      stream = buf.subarray(dataStart, dataEnd); body = dict;
      const after = s.indexOf('endobj', dataEnd); if (after > end) re.lastIndex = after;
    }
    objs.set(Number(m[1]), { dict: body, stream }); // a later copy of an object replaces an earlier one, as in an updated file
  }
  const inflate = o => {
    if (!o?.stream) return null; if (o.data !== undefined) return o.data;
    let d = o.stream;
    if (/\/Filter/.test(o.dict)) {
      if (!/\/FlateDecode/.test(o.dict) || /\/(?:DCTDecode|JPXDecode|CCITTFaxDecode|LZWDecode|ASCII85Decode)/.test(o.dict)) return (o.data = null);
      // INFLATE_MAX: a small file built to unpack into gigabytes is skipped instead of filling the computer's memory
      try { d = zlib.inflateSync(d, { maxOutputLength: INFLATE_MAX }); } catch { try { d = zlib.inflateRawSync(d, { maxOutputLength: INFLATE_MAX }); } catch { try { d = zlib.inflateSync(d, { finishFlush: zlib.constants.Z_SYNC_FLUSH, maxOutputLength: INFLATE_MAX }); } catch { return (o.data = null); } } }
      if (/\/Predictor\s+1[0-5]/.test(o.dict)) return (o.data = null); // only cross-reference tables use this
    }
    return (o.data = d);
  };
  // objects packed inside object streams
  for (const [, o] of [...objs]) {
    if (!/\/Type\s*\/ObjStm/.test(o.dict)) continue;
    const d = inflate(o)?.toString('latin1'); if (!d) continue;
    const n = Number(o.dict.match(/\/N\s+(\d+)/)?.[1]), first = Number(o.dict.match(/\/First\s+(\d+)/)?.[1]);
    const nums = d.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i < n; i++) { const id = nums[i * 2], offset = nums[i * 2 + 1], next = i + 1 < n ? nums[i * 2 + 3] : d.length - first; if (!objs.has(id)) objs.set(id, { dict: d.slice(first + offset, first + next), stream: null }); }
  }
  const ref = (dict, key) => { const r = dict.match(new RegExp(`/${key}\\s+(\\d+)\\s+\\d+\\s+R`)); return r ? Number(r[1]) : null; };
  // the inline << ... >> that follows /Key, or the dictionary it points at
  const sub = (dict, key) => {
    const i = dict.search(new RegExp(`/${key}\\s*<<`));
    if (i >= 0) { let depth = 0, j = dict.indexOf('<<', i); const a = j; for (; j < dict.length; j++) { if (dict.startsWith('<<', j)) { depth++; j++; } else if (dict.startsWith('>>', j)) { depth--; j++; if (!depth) break; } } return dict.slice(a, j + 1); }
    const r = ref(dict, key); return r !== null ? objs.get(r)?.dict || '' : '';
  };
  // the [ ... ] that follows /Key (brackets may nest), or the array object it points at
  const arr = (dict, key) => {
    const i = dict.search(new RegExp(`/${key}(?![A-Za-z])\\s*\\[`));
    if (i >= 0) { let depth = 0, j = dict.indexOf('[', i); const a = j; for (; j < dict.length; j++) { if (dict[j] === '[') depth++; else if (dict[j] === ']') { depth--; if (!depth) break; } } return dict.slice(a, j + 1); }
    const r = dict.match(new RegExp(`/${key}(?![A-Za-z])\\s+(\\d+)\\s+\\d+\\s+R`)); return r ? objs.get(Number(r[1]))?.dict || '' : '';
  };
  const cmapOf = font => {
    const tu = font && ref(font.dict, 'ToUnicode');
    const data = tu !== null && tu !== undefined ? inflate(objs.get(tu))?.toString('latin1') : null;
    if (!data) return null;
    const map = new Map(); let bytes = 1;
    // Some writers (macOS) list every character a glyph can stand for: "tab, return, space, no-break space" for the
    // space glyph, "hyphen, soft hyphen, hyphen" for the hyphen. Those mean one space and one hyphen.
    const uni = h0 => { const h = h0.replace(/\s+/g, ''); let t = ''; for (let i = 0; i + 4 <= h.length; i += 4) t += String.fromCharCode(parseInt(h.slice(i, i + 4), 16)); return t.length > 1 && /^[\t\r\n  ]+$/.test(t) ? ' ' : t.length > 1 && /^[-­‐‑]+$/.test(t) ? '-' : t; };
    const cs = data.match(/begincodespacerange\s*<([0-9a-f]+)>/i); if (cs) bytes = cs[1].length / 2;
    for (const blk of data.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const p of blk[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f\s]*)>/gi)) { map.set(parseInt(p[1], 16), uni(p[2])); if (!cs) bytes = Math.max(bytes, p[1].length / 2); }
    for (const blk of data.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
      for (const p of blk[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(?:<([0-9a-f\s]+)>|\[([^\]]*)\])/gi)) {
        const a = parseInt(p[1], 16), b = Math.min(parseInt(p[2], 16), a + 2000); if (!cs) bytes = Math.max(bytes, p[1].length / 2);
        if (p[3] !== undefined) { const base = p[3].replace(/\s+/g, ''); const last = parseInt(base.slice(-4), 16); if (a === b) map.set(a, uni(base)); else for (let c = a; c <= b; c++) map.set(c, uni(base.slice(0, -4)) + String.fromCharCode(last + c - a)); }
        else { const list = [...p[4].matchAll(/<([0-9a-f\s]+)>/gi)].map(x => uni(x[1])); for (let c = a; c <= b && c - a < list.length; c++) map.set(c, list[c - a]); }
      }
    }
    return { map, bytes: bytes >= 2 ? 2 : 1 };
  };
  // Everything needed to turn a font's codes into characters and widths.
  const fontCache = new Map();
  const fontOf = id => {
    if (fontCache.has(id)) return fontCache.get(id);
    const f = objs.get(id); const d = f?.dict || ''; const cm = cmapOf(f);
    const name = (d.match(/\/BaseFont\s*\/([^\s/<>[\]()]+)/)?.[1] || '').replace(/^[A-Z]{6}\+/, '').replace(/#20/g, ' ');
    const type0 = /\/Subtype\s*\/Type0/.test(d);
    let desc = sub(d, 'FontDescriptor'); let dw = 1000; const cidW = new Map(); let first = 0, widths = null, missing = 0, wscale = 0.001;
    if (type0) {
      const inl = d.match(/\/DescendantFonts\s*\[\s*(\d+)\s+\d+\s+R/); let dd = '';
      if (inl) dd = objs.get(Number(inl[1]))?.dict || ''; else { const r = ref(d, 'DescendantFonts'); const a = r !== null ? objs.get(r)?.dict || '' : ''; const m2 = a.match(/(\d+)\s+\d+\s+R/); dd = m2 ? objs.get(Number(m2[1]))?.dict || a : a; }
      dw = Number(dd.match(/\/DW\s+(-?[\d.]+)/)?.[1] ?? 1000); desc = sub(dd, 'FontDescriptor') || desc;
      const toks = arr(dd, 'W').match(/\[|\]|-?\d*\.?\d+/g) || [];
      for (let i = 1; i < toks.length - 1;) { // skip the outer [
        const c = Number(toks[i]); if (!Number.isFinite(c)) { i++; continue; }
        if (toks[i + 1] === '[') { let j = i + 2, k = c; while (j < toks.length && toks[j] !== ']') cidW.set(k++, Number(toks[j++])); i = j + 1; }
        else { const c2 = Number(toks[i + 1]), w = Number(toks[i + 2]); if (Number.isFinite(c2) && Number.isFinite(w)) for (let k = c; k <= Math.min(c2, c + 70000); k++) cidW.set(k, w); i += 3; }
      }
    } else {
      first = Number(d.match(/\/FirstChar\s+(\d+)/)?.[1] ?? 0); const w = arr(d, 'Widths').match(/-?\d*\.?\d+/g); if (w) widths = w.map(Number);
      missing = Number(desc.match(/\/MissingWidth\s+(-?[\d.]+)/)?.[1] ?? 0);
      const fm = arr(d, 'FontMatrix').match(/-?\d*\.?\d+(?:e-?\d+)?/gi); if (fm && Number(fm[0]) > 0) wscale = Number(fm[0]);
    }
    // what each code draws, for fonts with no Unicode table: the named encoding plus its listed differences
    let base = d.match(/\/Encoding\s*\/(\w+)/)?.[1] || ''; const ed = base ? '' : sub(d, 'Encoding'); if (!base) base = ed.match(/\/BaseEncoding\s*\/(\w+)/)?.[1] || '';
    const diff = new Map(); let code = 0;
    for (const tok of (ed && arr(ed, 'Differences')).match?.(/\/[^\s/[\]]+|-?\d+/g) || []) { if (tok[0] === '/') { const u = glyph(tok.slice(1)); if (u !== null) diff.set(code, u); code++; } else code = Number(tok); }
    const tex = /^(?:CM|SF|LM|EC|TC)[A-Z]*\d|^(?:CM|LM)(?:R|B|S|T|U|M|D|F|I)|^LMRoman|^LMSans|^LMMono/i.test(name);
    const texSym = /^(?:CMSY|CMBSY|MSAM|MSBM)\d/i.test(name), texMath = /^(?:CMMI|CMMIB|CMEX)\d/i.test(name); // TeX's symbol and maths fonts have their own layouts
    const type1 = /\/Subtype\s*\/Type1\b/.test(d);
    const bold = /bold|black|heavy|semibold|demi|ultra|[-,]bd\b|bx\d|(?:CM|SF|EC|LM)[A-Z]*BX|-B$|\bBd\b/i.test(name) || Number(desc.match(/\/FontWeight\s+(\d+)/)?.[1] || 0) >= 600 || (Number(desc.match(/\/Flags\s+(\d+)/)?.[1] || 0) & 262144) !== 0;
    const std = /courier|mono|consol|typewriter|CMTT|LMMono/i.test(name) ? null : /times|serif|roman|georgia|garamond|cambria|palatino|charter|CMR|CMB|CMTI|LMRoman|minion|book/i.test(name) && !/sans/i.test(name) ? W_TIMES : W_HELV;
    // how wide this font's own space is, where the file says (LaTeX fonts have no space glyph: words are just placed apart)
    let space = null;
    if (type0) { for (const [c, u] of cm?.map || []) if (u === ' ') { space = (cidW.get(c) ?? dw) / 1000; break; } }
    else if (widths && widths[32 - first] > 0 && !diff.has(32)) space = widths[32 - first] * wscale;
    else if (widths) for (const [c, u] of cm?.map || []) if (u === ' ' && widths[c - first] > 0) { space = widths[c - first] * wscale; break; }
    if (space !== null && (space < 0.1 || space > 0.7)) space = null;
    const out = {
      // A composite font's codes are two bytes, any other font's are one. (The Unicode table's own "code space"
      // cannot be trusted for this: some writers declare two bytes there for one-byte fonts.)
      name, bold, space, bytes: type0 ? 2 : 1, exact: type0 ? cidW.size > 0 : !!widths,
      char(c) {
        const u = cm?.map.get(c); if (u !== undefined) return u === '­' ? '-' : u; // a "soft hyphen" that is drawn is a hyphen
        if (this.bytes === 2) return '';
        if (diff.has(c)) return diff.get(c);
        if (base === 'MacRomanEncoding' && c >= 128) return MACROMAN[c - 128] || '';
        if (texSym && !base && !ed) return TEX_SYM[c] ?? '';
        if (texMath && !base && !ed) return c >= 0x3a && c <= 0x3f ? '.,</>*'[c - 0x3a] : c < 0x30 ? '' : String.fromCharCode(c);
        if (tex && !base && !ed) return texChar(c);
        if ((base === 'StandardEncoding' || (type1 && !base && !ed)) && STANDARD[c]) return STANDARD[c];
        return c >= 32 || c === 9 ? WIN1252[c] ?? String.fromCharCode(c) : '';
      },
      width(c) { // in units of the type size
        if (type0) return (cidW.get(c) ?? dw) / 1000;
        const w = widths?.[c - first];
        if (w > 0) return w * wscale;
        if (widths && missing > 0) return missing * wscale;
        if (!std) return 0.6;
        return (std[c - 32] ?? (c >= 160 ? 556 : 500)) / 1000;
      },
    };
    fontCache.set(id, out); return out;
  };
  const fontsOf = resDict => {
    const out = {}; const fd = sub(resDict, 'Font');
    for (const f of fd.matchAll(/\/([^\s/<>[\]()]+)\s+(\d+)\s+\d+\s+R/g)) out[f[1]] = Number(f[2]);
    return out;
  };
  // pages in reading order: follow the page tree from the catalog; fall back to the order the pages are stored in
  const pageIds = []; const seenNode = new Set();
  const tree = (id, hops) => {
    const o = objs.get(id); if (!o || seenNode.has(id) || hops > 40) return; seenNode.add(id);
    if (/\/Type\s*\/Page(?![a-zA-Z])/.test(o.dict)) { pageIds.push(id); return; }
    for (const k of (arr(o.dict, 'Kids').matchAll(/(\d+)\s+\d+\s+R/g))) tree(Number(k[1]), hops + 1);
  };
  for (const [, o] of objs) if (/\/Type\s*\/Catalog\b/.test(o.dict)) { const r = ref(o.dict, 'Pages'); if (r !== null) tree(r, 0); }
  for (const [id, o] of objs) if (/\/Type\s*\/Page(?![a-zA-Z])/.test(o.dict) && !pageIds.includes(id)) pageIds.push(id);

  // Walk a content stream, keeping where every run of glyphs lands.
  const run = (data, fonts, res, ctm0, depth, items) => {
    let ctm = ctm0; const saved = [];
    let tm = IDENT, tlm = IDENT, font = null, size = 10, tc = 0, tw = 0, th = 1, tl = 0, rise = 0;
    const show = bytes => {
      const f = font; let text = '', adv = 0;
      const step = f?.bytes === 2 ? 2 : 1;
      for (let i = 0; i + step <= bytes.length; i += step) {
        const code = step === 2 ? bytes.charCodeAt(i) << 8 | bytes.charCodeAt(i + 1) : bytes.charCodeAt(i);
        text += f ? f.char(code) : code >= 32 ? WIN1252[code] ?? String.fromCharCode(code) : '';
        adv += ((f ? f.width(code) : 0.5) * size + tc + (step === 1 && code === 32 ? tw : 0)) * th;
      }
      const M = mul(tm, ctm); const sxl = Math.hypot(M[0], M[1]) || 1, syl = Math.hypot(M[2], M[3]) || 1;
      const px = M[4] + rise * M[2], py = M[5] + rise * M[3];
      // along the direction the text runs (u) and across it (v), so sideways text keeps its own lines
      const ca = M[0] / sxl, sa = M[1] / sxl; const rot = Math.abs(sa) > 0.1 ? Math.round(Math.atan2(sa, ca) * 20) / 20 : 0;
      const u = rot ? px * ca + py * sa : px, v = rot ? -px * sa + py * ca : py;
      tm = mul([1, 0, 0, 1, adv, 0], tm);
      text = text.replace(/[\u0000-\u001f\u007f]+/g, ' '); // a line break or tab stored inside the text is just a space here
      if (text) items.push({ text, u, u1: u + adv * sxl, v, size: Math.abs(size) * syl, bold: !!f?.bold, exact: !!f?.exact, space: f?.space ?? null, rot });
    };
    const stack = []; let i = 0; const n = data.length;
    const ws = c => c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\f' || c === '\0';
    const num = k => { const v = stack[stack.length - k]; return typeof v === 'number' ? v : 0; };
    while (i < n) {
      const c = data[i];
      if (ws(c)) { i++; continue; }
      if (c === '%') { while (i < n && data[i] !== '\n' && data[i] !== '\r') i++; continue; }
      if (c === '(') { // literal string
        let depthP = 1, t = ''; i++;
        while (i < n && depthP) {
          const ch = data[i];
          if (ch === '\\') { const e = data[i + 1]; i += 2;
            if (e === 'n') t += '\n'; else if (e === 'r') t += '\r'; else if (e === 't') t += '\t'; else if (e === 'b') t += '\b'; else if (e === 'f') t += '\f';
            else if (e >= '0' && e <= '7') { let o = e; while (o.length < 3 && data[i] >= '0' && data[i] <= '7') o += data[i++]; t += String.fromCharCode(parseInt(o, 8) & 255); }
            else if (e === '\r') { if (data[i] === '\n') i++; } else if (e !== '\n') t += e;
            continue; }
          if (ch === '(') depthP++; else if (ch === ')') { depthP--; if (!depthP) { i++; break; } }
          t += ch; i++;
        }
        stack.push({ s: t }); continue;
      }
      if (c === '<' && data[i + 1] !== '<') { const e = data.indexOf('>', i); if (e < 0) break; const hex = data.slice(i + 1, e).replace(/\s+/g, ''); let t = ''; for (let k = 0; k < hex.length; k += 2) t += String.fromCharCode(parseInt((hex.slice(k, k + 2) + '0').slice(0, 2), 16)); stack.push({ s: t }); i = e + 1; continue; }
      if (c === '[') { stack.push('['); i++; continue; }
      if (c === ']') { const a = []; while (stack.length && stack[stack.length - 1] !== '[') a.unshift(stack.pop()); stack.pop(); stack.push({ a }); i++; continue; }
      if (c === '<' || c === '>') { i += 2; continue; }
      if (c === '/') { let j = i + 1; while (j < n && !ws(data[j]) && !'/[]()<>'.includes(data[j])) j++; stack.push({ n: data.slice(i + 1, j) }); i = j; continue; }
      let j = i; while (j < n && !ws(data[j]) && !'/[]()<>'.includes(data[j])) j++;
      if (j === i) { i++; continue; }
      const tok = data.slice(i, j); i = j;
      if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(tok)) { stack.push(Number(tok)); continue; }
      // operator
      switch (tok) {
        // the font, its size and the spacing settings are saved and restored along with the page transform
        case 'q': saved.push([ctm, font, size, tc, tw, th, tl, rise]); break;
        case 'Q': if (saved.length) [ctm, font, size, tc, tw, th, tl, rise] = saved.pop(); break;
        case 'cm': ctm = mul([num(6), num(5), num(4), num(3), num(2), num(1)], ctm); break;
        case 'BT': tm = tlm = IDENT; break;
        case 'Tf': { const name = stack[stack.length - 2]?.n; font = name !== undefined && fonts[name] !== undefined ? fontOf(fonts[name]) : null; const sz = stack[stack.length - 1]; if (typeof sz === 'number' && sz !== 0) size = sz; break; }
        case 'Tc': tc = num(1); break;
        case 'Tw': tw = num(1); break;
        case 'Tz': th = (num(1) || 100) / 100; break;
        case 'TL': tl = num(1); break;
        case 'Ts': rise = num(1); break;
        case 'Td': tlm = mul([1, 0, 0, 1, num(2), num(1)], tlm); tm = tlm; break;
        case 'TD': tl = -num(1); tlm = mul([1, 0, 0, 1, num(2), num(1)], tlm); tm = tlm; break;
        case 'Tm': tlm = [num(6), num(5), num(4), num(3), num(2), num(1)]; tm = tlm; break;
        case 'T*': tlm = mul([1, 0, 0, 1, 0, -tl], tlm); tm = tlm; break;
        case 'Tj': { const v = stack[stack.length - 1]; if (v?.s !== undefined) show(v.s); break; }
        case "'": { tlm = mul([1, 0, 0, 1, 0, -tl], tlm); tm = tlm; const v = stack[stack.length - 1]; if (v?.s !== undefined) show(v.s); break; }
        case '"': { tw = num(3); tc = num(2); tlm = mul([1, 0, 0, 1, 0, -tl], tlm); tm = tlm; const v = stack[stack.length - 1]; if (v?.s !== undefined) show(v.s); break; }
        case 'TJ': { const v = stack[stack.length - 1]; for (const x of v?.a || []) { if (typeof x === 'number') tm = mul([1, 0, 0, 1, -x / 1000 * size * th, 0], tm); else if (x?.s !== undefined) show(x.s); } break; }
        case 'Do': if (depth < 4) { // text drawn through a form (some exporters wrap whole pages this way)
          const name = stack[stack.length - 1]?.n; const xo = name !== undefined ? sub(res, 'XObject').match(new RegExp(`/${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+(\\d+)\\s+\\d+\\s+R`)) : null;
          const form = xo && objs.get(Number(xo[1]));
          if (form && /\/Subtype\s*\/Form/.test(form.dict)) {
            const d = inflate(form)?.toString('latin1');
            if (d) { const fm = (arr(form.dict, 'Matrix').match(/-?\d*\.?\d+(?:e-?\d+)?/gi) || []).map(Number); const r2 = sub(form.dict, 'Resources') || res; run(d, { ...fonts, ...fontsOf(r2) }, r2, fm.length === 6 ? mul(fm, ctm) : ctm, depth + 1, items); }
          }
        } break;
        case 'BI': { const e = data.indexOf('EI', i); i = e < 0 ? n : e + 2; break; } // inline image
        default:
      }
      stack.length = 0;
    }
  };

  // A link annotation's address: in its own /A action, or in an action object it points at
  const uriOf = d => {
    const lit = d.match(/\/URI\s*\(((?:\\.|[^\\)])*)\)/); if (lit) return lit[1].replace(/\\(.)/g, '$1').trim();
    const hex = d.match(/\/URI\s*<([0-9a-fA-F\s]*)>/); if (hex) { const h = hex[1].replace(/\s+/g, ''); let t = ''; for (let k = 0; k + 1 < h.length; k += 2) t += String.fromCharCode(parseInt(h.slice(k, k + 2), 16)); return t.trim(); }
    return '';
  };
  const lines = []; let pageNo = 0;
  for (const id of pageIds) {
    const o = objs.get(id); pageNo++;
    // where on this page each link is drawn, so a link can be matched to the line of text it sits on
    const marks = [];
    for (const a of arr(o.dict, 'Annots').matchAll(/(\d+)\s+\d+\s+R/g)) {
      const ad = objs.get(Number(a[1]))?.dict || ''; if (!/\/Subtype\s*\/Link\b/.test(ad)) continue;
      let u = uriOf(ad); if (!u) { const act = ref(ad, 'A'); if (act !== null) u = uriOf(objs.get(act)?.dict || ''); }
      const r = (arr(ad, 'Rect').match(/-?\d*\.?\d+/g) || []).map(Number);
      if (/^https?:\/\//i.test(u) && r.length === 4) marks.push({ url: u, x0: Math.min(r[0], r[2]), x1: Math.max(r[0], r[2]), y0: Math.min(r[1], r[3]), y1: Math.max(r[1], r[3]) });
    }
    let res = sub(o.dict, 'Resources');
    for (let parent = ref(o.dict, 'Parent'), hops = 0; !res && parent !== null && hops < 6; hops++) { const pd = objs.get(parent)?.dict || ''; res = sub(pd, 'Resources'); parent = ref(pd, 'Parent'); }
    const c = o.dict.match(/\/Contents\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/);
    let contents = c ? [...c[1].matchAll(/(\d+)\s+\d+\s+R/g)].map(x => Number(x[1])) : [];
    if (contents.length === 1 && !objs.get(contents[0])?.stream) contents = [...(objs.get(contents[0])?.dict || '').matchAll(/(\d+)\s+\d+\s+R/g)].map(x => Number(x[1]));
    const items = []; const data = contents.map(cid => inflate(objs.get(cid))?.toString('latin1') || '').join('\n');
    if (data) run(data, fontsOf(res), res, IDENT, 0, items);
    const here = mergeWrapped(toLines(items, pageNo));
    // A link goes with the line whose baseline lies inside its box (or nearest it) and whose text it overlaps
    // sideways. One that lies on no line stays unplaced.
    for (const k of marks) {
      let best = null, bestD = Infinity;
      for (const l of here) {
        if (l.rot || l.v == null) continue;
        const top = l.v, bottom = l.vLast ?? l.v, pad = 0.5 * (l.size || 10);
        if (bottom > k.y1 + pad || top < k.y0 - pad) continue;
        if (Math.min(k.x1, Math.max(l.x1 ?? -Infinity, l.x1Last ?? -Infinity)) <= Math.max(k.x0, Math.min(l.x, l.xBody ?? l.x))) continue;
        const mid = (k.y0 + k.y1) / 2, d = mid > top ? mid - top : mid < bottom ? bottom - mid : 0;
        if (d < bestD) { bestD = d; best = l; }
      }
      if (best) (best.links ||= []).push(k.url);
    }
    lines.push(...here);
  }
  // Links hidden behind words like "Github" or "LinkedIn" live in the page's link annotations, not its text.
  // (each line carries the ones drawn over it in .links; the rest are listed here too, with no place)
  const uris = new Set(lines.flatMap(l => l.links || [])); for (const [, o] of objs) for (const u of o.dict.matchAll(/\/URI\s*\(((?:\\.|[^\\)])*)\)/g)) { const v = u[1].replace(/\\(.)/g, '$1').trim(); if (/^https?:\/\//i.test(v)) uris.add(v); }
  if (lines.map(l => l.t).join('').replace(/\s/g, '').length < 80) throw new Error('No text could be read from that PDF. It may be a scan or an image. Export it as text-based PDF, or paste the text instead.');
  return { lines, links: [...uris] };
}

// Runs of glyphs -> the lines they form. Runs stay in the order the file draws them (which keeps side-by-side
// columns apart in most files); runs on one baseline become one line, read left to right.
function toLines(items, page) {
  let out = streamLines(items, page);
  if (scrambled(out)) out = placedLines(items, page);
  // a gap of more than a line and a half above a line is a break between blocks
  for (let i = 1; i < out.length; i++) { const a = out[i - 1], b = out[i]; b.sp = a.v - b.v > 1.75 * Math.max(a.size, b.size) || b.v > a.v + a.size; }
  return out;
}
// The runs of glyphs on one baseline (in the order the file draws them) -> one line of text, read left to right.
function lineFrom(drawn, page) {
  const cur = { items: drawn };
  {
    // Some files draw a stretch of text twice (a link, or bold made by overprinting). In the order the file draws
    // them, the second copy starts back inside what is already there: when it only repeats it, it is dropped.
    const passes = [[]]; let reach = -Infinity;
    for (const it of cur.items) { if (it.u < reach - 0.6 * it.size && passes[passes.length - 1].length) { passes.push([]); reach = -Infinity; } passes[passes.length - 1].push(it); reach = Math.max(reach, it.u1); }
    if (passes.length > 1) {
      const flat = p => p.map(i => i.text).join('').replace(/\s+/g, ''); const kept = [passes[0]];
      for (const p of passes.slice(1)) { const t = flat(p); if (t.length >= 2 && kept.some(k => flat(k).includes(t))) continue; kept.push(p); }
      cur.items = kept.flat();
    }
    const its = [...cur.items].sort((a, b) => a.u - b.u);
    // Letter-spaced text ("E X P E R I E N C E" set wide) is single glyphs at even gaps: there the even gap is not
    // a space, and only a clearly wider one is.
    const gaps = []; for (let i = 1; i < its.length; i++) if (its[i].text.trim().length === 1 && its[i - 1].text.trim().length === 1) gaps.push((its[i].u - its[i - 1].u1) / Math.max(its[i].size, its[i - 1].size));
    gaps.sort((a, b) => a - b); const mid = gaps[gaps.length >> 1];
    const tracked = gaps.length >= 3 && gaps.length >= (its.length - 1) * 0.7 && mid > 0.04 && mid < 0.6 ? mid : 0;
    let t = '', prev = null, chars = 0, boldChars = 0, textX = null; const sizes = new Map();
    for (const it of its) {
      const s = Math.max(it.size, prev?.size || 0);
      if (prev) {
        if (Math.abs(it.u - prev.u) < 0.1 * s && it.text === prev.text) continue; // the same text drawn twice (a shadow, or bold faked by overprinting)
        const gap = it.u - prev.u1;
        // A gap is a space when it is about half this font's own space or more. Type is often set tight, and
        // light fonts have narrow spaces, so the bar follows the font where the file gives its space width.
        const sp = Math.min(it.space ?? 0.25, prev.space ?? 0.25);
        const bar = tracked ? Math.max(tracked * 1.9, 0.2) : it.exact && prev.exact ? Math.min(0.16, Math.max(0.07, sp * 0.45)) : 0.22;
        if (gap > Math.max(1.5, tracked * 6) * s) t += '\t';
        else if (gap > bar * s && !/\s$/.test(t) && !/^\s/.test(it.text)) t += ' ';
      }
      // where the text after a bullet starts: the first run with letters in it, once only a bullet has been read
      if (textX === null && it.text.trim() && t.trim() && BULLET_AT.test(clean(t).trim() + ' x') && clean(t).replace(BULLET_AT, '').trim() === '') textX = it.u;
      t += it.text; prev = it;
      const n = it.text.replace(/\s/g, '').length; chars += n; if (it.bold) boldChars += n; const k = Math.round(it.size * 4) / 4; sizes.set(k, (sizes.get(k) || 0) + n);
    }
    if (!t.trim()) return null;
    const size = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] || its[0].size; const ct = clean(t).trim();
    return { t, bold: chars > 0 && boldChars >= chars * 0.75, size, x: its[0].u, x1: Math.max(...its.map(i => i.u1)), v: its[0].v, tx: textX, page, bullet: BULLET_AT.test(ct) && ct.replace(BULLET_AT, '').length > 0, rot: its[0].rot };
  }
}
// Lines in the order the file draws them, which in most files is reading order and keeps side-by-side columns apart.
function streamLines(items, page) {
  const out = []; let cur = null;
  const flush = () => { if (cur) { const l = lineFrom(cur.items, page); if (l) out.push(l); cur = null; } };
  for (const it of items) {
    let same = false;
    if (cur && cur.rot === it.rot) {
      // Raised or lowered small type (the "st" of 1st) sits beside the text and belongs to its line. A smaller
      // line set close under a big one (a tagline under a name) overlaps it sideways and does not.
      const big = Math.max(it.size, cur.size), small = Math.min(it.size, cur.size);
      const under = big > small * 1.25 && it.u < cur.u1 - 0.5 * small && it.u1 > cur.u0 + 0.5 * small;
      same = Math.abs(it.v - cur.v) <= 0.45 * (under ? small : big);
    }
    if (same) { cur.items.push(it); cur.size = Math.max(cur.size, it.size); cur.u0 = Math.min(cur.u0, it.u); cur.u1 = Math.max(cur.u1, it.u1); }
    else { flush(); cur = { items: [it], v: it.v, rot: it.rot, size: it.size, u0: it.u, u1: it.u1 }; }
  }
  flush();
  return out;
}
// Is the drawing order NOT reading order? Files made by web-page printers draw text in batches (all the headings,
// then all the body text), so a later batch starts again higher up the page, in the same place as an earlier
// one. Two real columns also start again higher up, but side by side, never over each other.
function scrambled(lines) {
  const runs = []; let r = null;
  for (const l of lines) { if (l.rot) continue; if (!r || l.v > r.last + 1.5 * l.size) { r = { x0: l.x, x1: l.x1, top: l.v, bottom: l.v, last: l.v, n: 0, vs: [], chars: 0 }; runs.push(r); } r.x0 = Math.min(r.x0, l.x); r.x1 = Math.max(r.x1, l.x1); r.bottom = Math.min(r.bottom, l.v); r.top = Math.max(r.top, l.v); r.last = l.v; r.n++; r.vs.push([l.v, l.size]); r.chars += l.t.length; }
  for (let i = 1; i < runs.length; i++) for (let j = 0; j < i; j++) {
    const a = runs[j], b = runs[i]; if (a.n < 2 || b.n < 2) continue;
    const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.top, b.top) - Math.max(a.bottom, b.bottom);
    if (w > 0.5 * Math.min(a.x1 - a.x0, b.x1 - b.x0) && h > 0.5 * Math.min(a.top - a.bottom, b.top - b.bottom) && h > 20) return true;
    // ...or a column of dates drawn after the entries it belongs to: beside them, short, and on their baselines
    if (w <= 0 && b.n >= 3 && b.n <= a.n * 0.6 && b.chars / b.n <= 32 && b.vs.filter(([v, s]) => a.vs.some(([v2]) => Math.abs(v - v2) <= 0.3 * s)).length >= b.n * 0.7) return true;
  }
  return false;
}
// Lines by where they sit on the page: rows from top to bottom; where the page has two independent columns,
// the left one in full and then the right one.
function placedLines(items, page) {
  const flat = items.map((it, k) => ({ ...it, k })).filter(i => !i.rot).sort((a, b) => b.v - a.v || a.u - b.u);
  const rows = [];
  for (const it of flat) {
    let row = null;
    for (let r = rows.length - 1; r >= 0 && r >= rows.length - 4 && !row; r--) {
      const R = rows[r], big = Math.max(it.size, R.size), small = Math.min(it.size, R.size), dv = Math.abs(it.v - R.v); if (dv > 0.45 * big) continue;
      const under = big > small * 1.25 && R.items.some(o => it.u < o.u1 - 0.5 * small && it.u1 > o.u + 0.5 * small);
      if (dv <= 0.45 * (under ? small : big)) row = R;
    }
    if (row) { row.items.push(it); row.size = Math.max(row.size, it.size); } else rows.push({ v: it.v, size: it.size, items: [it] });
  }
  // each row's pieces: runs of text with no wide gap inside
  for (const R of rows) { R.items.sort((a, b) => a.u - b.u); R.cells = []; let c = null; for (const it of R.items) { if (!c || it.u - c.u1 > 1.5 * R.size) { c = { u0: it.u, u1: it.u1, items: [] }; R.cells.push(c); } c.items.push(it); c.u1 = Math.max(c.u1, it.u1); } }
  // a gutter: a vertical strip that almost no row's text crosses, with real text on both sides of it
  const cells = rows.flatMap(R => R.cells); if (!cells.length) return [];
  const X0 = Math.min(...cells.map(c => c.u0)), X1 = Math.max(...cells.map(c => c.u1)), BIN = 3, n = Math.max(1, Math.ceil((X1 - X0) / BIN));
  const cover = new Array(n).fill(0); for (const c of cells) for (let b = Math.max(0, Math.floor((c.u0 - X0) / BIN)); b <= Math.min(n - 1, Math.floor((c.u1 - X0) / BIN)); b++) cover[b]++;
  let gutter = null; const few = Math.max(1, Math.floor(rows.length * 0.05));
  for (let b = Math.floor(n * 0.15); b < n * 0.85; b++) {
    if (cover[b] > few) continue; let e = b; while (e + 1 < n * 0.85 && cover[e + 1] <= few) e++;
    if ((e - b + 1) * BIN >= 9 && (!gutter || e - b > gutter.e - gutter.b)) gutter = { b, e, x: X0 + (b + e + 1) / 2 * BIN }; b = e;
  }
  if (gutter) {
    const side = c => (c.u1 <= gutter.x + 2 ? 'L' : c.u0 >= gutter.x - 2 ? 'R' : 'F'); const len = c => c.items.reduce((a, i) => a + i.text.length, 0);
    let L = 0, Rn = 0, Lonly = 0, Ronly = 0, cl = 0, cr = 0;
    for (const R of rows) { const l = R.cells.some(c => side(c) === 'L'), r = R.cells.some(c => side(c) === 'R'); if (l) L++; if (r) Rn++; if (l && !r) Lonly++; if (r && !l) Ronly++; for (const c of R.cells) { if (side(c) === 'L') cl += len(c); else if (side(c) === 'R') cr += len(c); } }
    // side by side and independent: both sides carry real text and each has rows of its own. (A column of dates
    // or labels has none: every one of its rows sits beside a row of the main text.)
    if (!(L >= 6 && Rn >= 6 && Math.min(cl, cr) >= 0.1 * (cl + cr) && Lonly >= 0.25 * L && Ronly >= 0.25 * Rn)) gutter = null;
    else for (const R of rows) for (const c of R.cells) c.side = side(c);
  }
  const out = []; const put = (its, v) => { const l = lineFrom([...its].sort((a, b) => a.k - b.k), page); if (l) { l.v = v; out.push(l); } };
  if (!gutter) { for (const R of rows) put(R.items, R.v); return out; }
  let left = [], right = []; const flushCols = () => { for (const [its, v] of [...left, ...right]) put(its, v); left = []; right = []; };
  for (const R of rows) {
    if (R.cells.some(c => c.side === 'F')) { flushCols(); put(R.items, R.v); continue; }
    const l = R.cells.filter(c => c.side === 'L').flatMap(c => c.items), r = R.cells.filter(c => c.side === 'R').flatMap(c => c.items);
    if (l.length) left.push([l, R.v]); if (r.length) right.push([r, R.v]);
  }
  flushCols(); return out;
}

// A sentence that wraps is several lines on the page; put it back together so that a list item is one line,
// as it is in a Word file. Only joined when the geometry and the wording both say it is the same sentence.
const SMALL_END = /(?:[,;&/(+]|\b(?:and|or|of|the|to|in|for|with|a|an|on|by|using|via|as|at|from|that|which|into|across|between|including|through|over|under|while|their|its|our|my))$/i;
function mergeWrapped(lines) {
  const out = [];
  // how far right the text of each page reaches: a line that stops there is full, and what follows may be its rest
  const right = new Map(); for (const l of lines) if (l.x1 != null && !l.rot) right.set(l.page, Math.max(right.get(l.page) ?? -Infinity, l.x1));
  for (const b of lines) {
    const a = out[out.length - 1];
    if (a && continues(a, b, right.get(a.page))) {
      const at = a.t.replace(/\s+$/, ''), bt = b.t.replace(/^\s+/, '');
      a.t = /[A-Za-z]-$/.test(at) && /^[a-z]/.test(bt) ? at + bt : `${at} ${bt}`;
      a.vLast = b.v; a.x1Last = b.x1; a.xBody = b.x; a.n = (a.n || 1) + 1; a.lastT = b.t; continue;
    }
    out.push(b);
  }
  return out;
}
function continues(a, b, right) {
  if (a.page !== b.page || a.rot !== b.rot || b.bullet || /\t/.test(b.t.trim())) return false;
  const size = a.size; if (Math.abs(a.size - b.size) > 0.06 * size) return false;
  const last = clean(a.lastT ?? a.t).trim(), next = clean(b.t).trim(); if (!last || !next) return false;
  const lower = /^[a-z(]/.test(next), open = SMALL_END.test(last), ended = /[.!?:]$/.test(last);
  // Words set in bold inside a sentence can leave one of its lines mostly bold. Lines of different weight are
  // joined only inside a list item, and only when the wording plainly runs on.
  if (a.bold !== b.bold && !(a.bullet && (lower || (open && !ended)))) return false;
  // lines of one sentence sit a normal line apart; web pages set them wider, so wording that plainly runs on allows more
  const lead = (a.vLast ?? a.v) - b.v; if (lead < 0.7 * size || lead > (lower || (open && !ended) ? 2.3 : 1.75) * size) return false;
  if (a.bullet) {
    // a hanging indent: the wrapped line starts under the item's text, not under its bullet
    const under = a.xBody ?? a.tx;
    if (under !== null && under !== undefined && Math.abs(b.x - under) <= 0.45 * size && b.x > a.x + 0.3 * size) return true;
    if (Math.abs(b.x - (a.xBody ?? a.x)) <= 0.45 * size || (under === null || under === undefined) && b.x > a.x) return (lower || open) && last.length >= 30;
    return false;
  }
  // plain sentences: the line above must read as unfinished prose
  if (/\t/.test((a.lastT ?? a.t).trim())) return false;
  // a line that starts in lower case under a line of the same look continues it, even in a narrow column
  const words = last.split(/\s+/).length; if ((words < 7 && !(lower && words >= 2)) || /^[^a-z]+$/.test(last)) return false;
  const aligned = a.n > 1 ? Math.abs(b.x - a.xBody) <= 0.45 * size : b.x >= a.x - 3 * size && b.x <= a.x + 0.45 * size;
  // A full line: it reached the right edge, and the next line's first word would not have fit after it. What
  // follows is its rest even when it starts with a capital ("…MongoDB, Prisma" / "ORM, Drift"), unless it opens
  // a row of its own ("Tools: …").
  const x1 = a.x1Last ?? a.x1, first = next.split(/\s+/)[0], per = (b.x1 - b.x) / Math.max(1, next.length);
  const full = right != null && x1 != null && per > 0 && x1 + (first.length + 1) * per > right - 0.2 * size && !/^[A-Z][A-Za-z &/+-]{1,36}:\s/.test(next);
  return aligned && (lower || (open && !ended) || (full && !ended));
}
