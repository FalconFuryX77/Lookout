// A company's reputation: what people have written about working there, good and bad, each point summarised by AI
// with the pages it came from. Its rules:
//  - no score, stars, rating, tally or single verdict anywhere, in the data or on screen;
//  - good points and bad points, each with its date and linked source(s), newest first; points older than two years
//    are shown apart; remarks about pay are quoted with their source and date, never turned into a range;
//  - nothing is fetched until the person asks, and one company is looked up at a time;
//  - it needs AI: there is no rule-based version. Lookout's own part is reading its hiring history for the company,
//    Hacker News (the HN Search API) and the news it already stored, and handing that to the AI.
//
// One standard prompt and one answer format, used by every route: the person's own agent (the connector tools
// reputation_requests, get_reputation_brief, save_reputation; also a run Lookout starts, src/runagent.mjs) and Gemini
// with Google Search (src/ai.mjs). Whatever comes back passes validateReputation before it is kept.
//
// Stored per company, not per profile: S.reputation[companyKey] = { name, request?, running?, result?, note? }.
import { decodeEntities } from './util.mjs';
import { testMode } from './ai.mjs';
import { AgentError, clientName } from './agent.mjs';

// ---------------------------------------------------------------- links to sites that refuse automated readers
// Each opens that site's own search for the company, in the person's browser. {q} is the company name, URL-encoded.
// Kept in one table so a wrong address is corrected in one place.
export const SEARCH_SITES = [
  { id: 'glassdoor', name: 'Glassdoor', url: 'https://www.glassdoor.co.in/Search/results.htm?keyword={q}' },
  { id: 'ambitionbox', name: 'AmbitionBox', url: 'https://www.ambitionbox.com/search?q={q}' },
  { id: 'indeed', name: 'Indeed', url: 'https://www.indeed.com/companies/search?q={q}' },
  { id: 'blind', name: 'Blind', url: 'https://www.teamblind.com/search/{q}' },
  { id: 'reddit', name: 'Reddit', url: 'https://www.reddit.com/search/?q={q}' },
  { id: 'hn', name: 'Hacker News', url: 'https://hn.algolia.com/?q={q}' },
];
export const searchLinks = name => SEARCH_SITES.map(s => ({ id: s.id, name: s.name, url: s.url.replace('{q}', encodeURIComponent(String(name || '').trim())) }));

// ---------------------------------------------------------------- the standard prompt
// Plain text with no provider-specific syntax, so the same words work for Gemini, Claude Code or any other agent.
export const REPUTATION_SYSTEM = [
  'You look up what people have written about working at one company, for a person deciding whether to apply there. Lookout, their job search app, shows your answer with the sources you give, labelled as written by AI, for them to check.',
  '',
  'Rules:',
  '0. Search before you answer. Search the web for the company on each of these sites: Glassdoor, AmbitionBox, Indeed, Blind, Reddit and Hacker News, and once more on the whole web for people writing about working there (interviews, layoffs, pay, management). Search under the company\'s own name, and under its website\'s name if that differs. Open the pages that look like they are about working there. Never answer from what you already know about the company.',
  '1. Report only what the sources say. Add no opinion of your own and do not guess.',
  '2. Every point needs at least one source: the address of the page you read it on, the name of the site, and the date the page or comment was written (YYYY-MM-DD, or YYYY-MM, or YYYY). If you cannot find when something was written, leave that source out. Never invent a source, an address or a date. Use only pages you actually opened, or the pages given to you below.',
  '3. Write each point as one or two plain sentences in your own words, saying who said it ("Two former engineers say ...", "A news report says ..."). Quote nothing longer than a short phrase, except remarks about pay (rule 6).',
  '4. Put what people valued about working there in "good", and what they disliked or warned about in "bad". Layoffs, pay that was owed and not paid, withdrawn offers and long unpaid tasks for applicants belong in "bad". Funding news on its own is neither, unless the source says what it means for the people who work there.',
  '5. Prefer recent material. Older material may be included with its real date; Lookout shows points older than two years apart.',
  '6. "pay": copy what people wrote about pay word for word, each remark with its source. Never work out a salary range, an average or an estimate.',
  '7. Never give a score, a rating, stars, a grade, a ranking, an overall verdict or a recommendation, and do not copy a site\'s star rating or score into a point. The person decides.',
  '8. When only one source says something, give only that source; do not pad a point with more. Lookout tells the person how many sources each point has.',
  '9. If nothing you read says anything about working there, return empty lists and "nothingFound": true. Do not pad the answer with general facts about the company. "Nothing found" is an answer only after the searches of rule 0.',
  '10. "read": list every search you ran and every page you read, whether or not it gave a point. For a search: its name is the site and the words you searched for (for example "Glassdoor: Example Co reviews"), its address the search page or the first result you opened. For a page: its name, its address and its date if known. "via" is "lookout" for a page from the material below, or "search" for anything you searched or found yourself.',
  '11. Sites such as Glassdoor, AmbitionBox, Indeed and Blind often refuse automated readers. If a page does not open, leave it out; do not describe what it might say.',
  '',
  'Answer with one JSON object and nothing else, in exactly this shape:',
  '{"good": [{"text": "...", "sources": [{"name": "...", "url": "https://...", "date": "YYYY-MM-DD"}]}],',
  ' "bad": [{"text": "...", "sources": [{"name": "...", "url": "https://...", "date": "YYYY-MM-DD"}]}],',
  ' "pay": [{"quote": "...", "source": {"name": "...", "url": "https://...", "date": "YYYY-MM-DD"}}],',
  ' "read": [{"name": "...", "url": "https://...", "date": "YYYY-MM-DD", "via": "search"}],',
  ' "nothingFound": false}',
].join('\n');

/** The question: the company, today's date, and the material Lookout read itself. */
export function reputationUser(m) {
  return [`The company: ${m.company.name}`, `Its website: ${m.company.website || 'not known'}`, `What it does: ${m.company.about || 'not known'}`,
    `Today's date: ${new Date(m.at || Date.now()).toISOString().slice(0, 10)}`, '',
    'What Lookout has already read for you (JSON). Use it as material; check anything you rely on.', JSON.stringify(materialForAi(m), null, 1)].join('\n');
}
const materialForAi = m => ({ hackerNews: m.hackerNews, news: m.news, hiringHistory: m.hiringHistory });

// ---------------------------------------------------------------- the answer format
const SRC = { type: 'object', properties: { name: { type: 'string', minLength: 1, maxLength: 80, description: 'The site or publication, e.g. "Hacker News".' }, url: { type: 'string', minLength: 8, maxLength: 600, description: 'The page it came from (https://...).' }, date: { type: 'string', minLength: 4, maxLength: 10, description: 'When it was written: YYYY-MM-DD, YYYY-MM or YYYY.' } }, required: ['name', 'url', 'date'], additionalProperties: false };
const POINT = { type: 'object', properties: { text: { type: 'string', minLength: 1, maxLength: 400, description: 'One or two plain sentences saying who said what.' }, sources: { type: 'array', minItems: 1, maxItems: 8, items: SRC } }, required: ['text', 'sources'], additionalProperties: false };
export const ANSWER_SCHEMA = { type: 'object', properties: {
  good: { type: 'array', maxItems: 30, items: POINT, description: 'What people valued about working there.' },
  bad: { type: 'array', maxItems: 30, items: POINT, description: 'What people disliked or warned about.' },
  pay: { type: 'array', maxItems: 20, items: { type: 'object', properties: { quote: { type: 'string', minLength: 1, maxLength: 300, description: 'Word for word.' }, source: SRC }, required: ['quote', 'source'], additionalProperties: false }, description: 'Remarks about pay, quoted as written.' },
  read: { type: 'array', maxItems: 80, items: { type: 'object', properties: { name: { type: 'string', minLength: 1, maxLength: 80 }, url: { type: 'string', minLength: 8, maxLength: 600 }, date: { type: 'string', maxLength: 10 }, via: { type: 'string', enum: ['lookout', 'search'] } }, required: ['name', 'url'], additionalProperties: false }, description: 'Every page read.' },
  nothingFound: { type: 'boolean', description: 'true when nothing read says anything about working there.' },
}, required: ['good', 'bad', 'pay', 'read'], additionalProperties: false };
export const LIMITS = { points: 30, pay: 20, read: 80, sources: 8, text: 400, quote: 300, name: 80, url: 600 };

// ---------------------------------------------------------------- the check every answer passes
// Control characters, zero-width marks and direction overrides. Built from character codes so that no invisible
// character sits in this file.
const INVISIBLE = new RegExp(`[${[[0x00, 0x1f], [0x7f, 0x9f], [0x200b, 0x200f], [0x2028, 0x202e], [0x2060, 0x206f], [0xfeff, 0xfeff]].map(([a, b]) => `${String.fromCharCode(a)}-${String.fromCharCode(b)}`).join('').replace(/[\]\\^-]/g, c => (c === '-' ? c : `\\${c}`))}]`, 'g');
// Plain text only: tags are removed (before and after entities are decoded), invisible characters and runs of spaces
// go, and the length is bounded. The window escapes it again when it shows it.
export function plain(s, n = 400) {
  const strip = t => t.replace(/<[^>]*>/g, ' ');
  return strip(decodeEntities(strip(String(s ?? '')))).replace(INVISIBLE, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
}
export function webUrl(u) {
  const s = String(u ?? '').trim(); if (!s || s.length > LIMITS.url || !/^https?:\/\/[^\s<>"'`]+$/i.test(s)) return '';
  try { const x = new URL(s); if (!['http:', 'https:'].includes(x.protocol) || !x.hostname.includes('.') || x.username || x.password) return ''; return x.href; } catch { return ''; }
}
/** YYYY, YYYY-MM or YYYY-MM-DD (an ISO time is cut to its day); '' when it is not a real date, or in the future. */
export function normDate(d, now = Date.now()) {
  const s = String(d ?? '').trim().slice(0, 10); const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(s); if (!m) return '';
  const y = +m[1], mo = m[2] ? +m[2] : 1, da = m[3] ? +m[3] : 1;
  if (y < 1990 || mo < 1 || mo > 12) return '';
  const t = Date.UTC(y, mo - 1, da); const back = new Date(t); if (back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== da) return '';
  if (t > now + 2 * 864e5) return '';
  return s;
}
/** The last day a partial date can mean ("2024" -> 2024-12-31), so a date is never made to look older than it is. */
export const dateEnd = d => { if (!d) return ''; if (d.length === 10) return d; if (d.length === 7) { const [y, m] = d.split('-').map(Number); return `${d}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; } return `${d}-12-31`; };
// A field named like a score, and words that state one. A point that gives a site's rating is left out.
const RATING_KEY = /score|rating|rated|stars?$|grade|verdict|rank|overall|recommend|sentiment|thumbs|percent/i;
const RATING_TEXT = /\b\d(?:[.,]\d+)?\s*(?:\/|out of)\s*(?:5|10|100)\b|\b(?:\d(?:[.,]\d+)?|one|two|three|four|five|half a)\s*(?:-|\s)?stars?\b|[★☆⭐]|\brated\s+(?:at\s+)?\d|\b(?:rating|score)\s+(?:of\s+|is\s+|was\s+)?\d/i;
const KNOWN = { top: ['good', 'bad', 'pay', 'read', 'nothingFound', 'company', 'couldNotSearch', 'reason'], point: ['text', 'sources'], source: ['name', 'url', 'date'], pay: ['quote', 'source'], read: ['name', 'url', 'date', 'via'] };
const hostName = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const newestOf = srcs => srcs.reduce((a, s) => (dateEnd(s.date) > a ? dateEnd(s.date) : a), '');

/**
 * Check and tidy an answer. Returns { ok, value, problems, refused }.
 * value: { good, bad, pay, read, nothingFound }, each point { text, sources: [{ name, url, date }] } with its sources
 * newest first, and the points newest first. problems: what was left out and why (said back to an agent).
 */
export function validateReputation(input, { now = Date.now() } = {}) {
  const problems = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, value: null, problems, refused: 'The answer is not a JSON object with good, bad, pay and read.' };
  const ratingKeys = new Set();
  const note = (obj, allowed) => { if (obj && typeof obj === 'object' && !Array.isArray(obj)) for (const k of Object.keys(obj)) if (!allowed.includes(k) && RATING_KEY.test(k)) ratingKeys.add(k); };
  note(input, KNOWN.top);
  const source = s => {
    note(s, KNOWN.source); if (!s || typeof s !== 'object') return null;
    const url = webUrl(s.url); if (!url) return null;
    const date = normDate(s.date, now); if (!date) return null;
    return { name: plain(s.name, LIMITS.name) || hostName(url), url, date };
  };
  const points = (list, side) => {
    const out = [];
    for (const [i, p] of (Array.isArray(list) ? list : []).slice(0, LIMITS.points).entries()) {
      note(p, KNOWN.point);
      const text = plain(p?.text, LIMITS.text); const label = `${side} point ${i + 1}${text ? ` ("${text.slice(0, 50)}")` : ''}`;
      if (!text) { problems.push(`Left out ${label}: it has no text.`); continue; }
      if (RATING_TEXT.test(text)) { problems.push(`Left out ${label}: it states a rating or score, and Lookout shows none.`); continue; }
      const seen = new Set(); const sources = [];
      for (const s of (Array.isArray(p?.sources) ? p.sources : []).slice(0, LIMITS.sources)) { const x = source(s); if (x && !seen.has(x.url)) { seen.add(x.url); sources.push(x); } }
      if (!sources.length) { problems.push(`Left out ${label}: it has no source with a web address (http or https) and a date.`); continue; }
      sources.sort((a, b) => dateEnd(b.date).localeCompare(dateEnd(a.date)));
      out.push({ text, sources });
    }
    return out.sort((a, b) => newestOf(b.sources).localeCompare(newestOf(a.sources)));
  };
  const good = points(input.good, 'good'), bad = points(input.bad, 'bad');
  const pay = [];
  for (const [i, q] of (Array.isArray(input.pay) ? input.pay : []).slice(0, LIMITS.pay).entries()) {
    note(q, KNOWN.pay);
    const quote = plain(q?.quote, LIMITS.quote).replace(/^["“”']+|["“”']+$/g, '').trim(); const src = source(q?.source);
    if (!quote) { problems.push(`Left out pay remark ${i + 1}: it has no words.`); continue; }
    if (RATING_TEXT.test(quote)) { problems.push(`Left out pay remark ${i + 1}: it states a rating or score.`); continue; }
    if (!src) { problems.push(`Left out pay remark ${i + 1} ("${quote.slice(0, 40)}"): it has no source with a web address and a date.`); continue; }
    pay.push({ quote, source: src });
  }
  pay.sort((a, b) => dateEnd(b.source.date).localeCompare(dateEnd(a.source.date)));
  const read = []; const urls = new Set();
  for (const r of (Array.isArray(input.read) ? input.read : []).slice(0, LIMITS.read)) {
    note(r, KNOWN.read); const url = webUrl(r?.url); if (!url || urls.has(url)) continue;
    urls.add(url); read.push({ name: plain(r?.name, LIMITS.name) || hostName(url), url, date: normDate(r?.date, now), via: r?.via === 'lookout' ? 'lookout' : 'search' });
  }
  // every page a point or a quote names was read, even when the answer forgot to list it
  for (const s of [...good, ...bad].flatMap(p => p.sources).concat(pay.map(q => q.source))) if (!urls.has(s.url)) { urls.add(s.url); read.push({ ...s, via: 'search' }); }
  for (const k of ratingKeys) problems.push(`Left out "${k}": Lookout keeps no score, rating or verdict.`);
  const nothingFound = !good.length && !bad.length && !pay.length;
  const hadPoints = ['good', 'bad', 'pay'].some(k => Array.isArray(input[k]) && input[k].length);
  if (nothingFound && hadPoints && input.nothingFound !== true) return { ok: false, value: null, problems, refused: `Nothing was saved: every point was left out. ${problems.join(' ')}` };
  return { ok: true, value: { good, bad, pay, read, nothingFound }, problems, refused: '' };
}

/** Points written within two years of `now`, and the older ones, each list newest first. */
export function splitByAge(points, now = Date.now()) {
  const cut = new Date(now); cut.setUTCFullYear(cut.getUTCFullYear() - 2); const c = cut.toISOString().slice(0, 10);
  return { recent: points.filter(p => newestOf(p.sources) >= c), older: points.filter(p => newestOf(p.sources) < c), before: c };
}

/** An answer written as text (Gemini with Google Search cannot be held to a schema): the JSON object in it, or null. */
export function parseLoose(text) {
  const s = String(text || '').replace(/```(?:json)?/gi, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}'); if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}

/** Which route looks a company up: the person's agent, Gemini with a paid key, a free key that cannot search, or none. */
export function routeFor({ agent = null, hasKey = false, refused = null } = {}) {
  if (agent) return 'agent';
  if (hasKey) return refused ? 'free' : 'gemini';
  return 'noai';
}

// ---------------------------------------------------------------- Hacker News, through its public search API
export const HN_API = 'https://hn.algolia.com/api/v1/search_by_date';
export const HN_WORK_WORDS = ['worked', 'interview', 'culture', 'layoffs', 'salary', 'management'];
/** What Hacker News has about a company: stories and comments naming it, newest first. Refuses in test mode. */
export async function readHackerNews(name, { fetchImpl = globalThis.fetch, timeoutMs = 15000 } = {}) {
  const q = String(name || '').trim(); const searched = `https://hn.algolia.com/?q=${encodeURIComponent(q)}`;
  if (testMode()) return { ok: false, searched, items: [], error: 'Test mode (LOOKOUT_OFFLINE=1): Lookout reads nothing from the internet.' };
  // The search is fuzzy by default and also matches user names ("Zoho" finds the user "zoobab"), so: the exact name,
  // in titles and text only, once with each word people use when they write about working somewhere. Most mentions
  // of a company are about its product; these words bring up the ones about the workplace.
  const hits = []; const seen = new Set(); let total = 0; let lastError = '';
  for (const word of HN_WORK_WORDS) {
    try {
      const r = await fetchImpl(`${HN_API}?query=${encodeURIComponent(`"${q}" ${word}`)}&tags=(story,comment)&hitsPerPage=20&typoTolerance=false&restrictSearchableAttributes=title,comment_text,story_text`, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/json' } });
      if (!r.ok) { lastError = `Hacker News search answered ${r.status}.`; continue; }
      const data = await r.json(); total += Number(data?.nbHits) || 0;
      for (const h of Array.isArray(data?.hits) ? data.hits : []) { const k = String(h?.objectID || ''); if (k && !seen.has(k)) { seen.add(k); hits.push(h); } }
    } catch (e) { lastError = `Could not read Hacker News search (${String(e?.message || e).slice(0, 120)}).`; }
  }
  if (!hits.length && lastError) return { ok: false, searched, items: [], error: lastError };
  const data = { hits: hits.filter(h => !/who wants to be hired|freelancer\? seeking/i.test(String(h?.title || h?.story_title || ''))).sort((a, b) => String(b?.created_at || '').localeCompare(String(a?.created_at || ''))), nbHits: total };
  const want = q.toLowerCase();
  const items = (Array.isArray(data?.hits) ? data.hits : []).map(h => {
    const id = String(h?.objectID || '').replace(/\D/g, ''); const comment = typeof h?.comment_text === 'string';
    return { title: plain(h?.title || h?.story_title || '', 200) || 'A comment', kind: comment ? 'comment' : 'story', url: id ? `https://news.ycombinator.com/item?id=${id}` : '', date: normDate(String(h?.created_at || '').slice(0, 10)), text: plain(h?.comment_text || h?.story_text || '', 600) };
  }).filter(x => x.url && `${x.title} ${x.text}`.toLowerCase().includes(want));
  return { ok: true, searched, items, total: Number(data?.nbHits) || items.length };
}

// ---------------------------------------------------------------- the service: store, routes, agent tools
const own = (o, k) => (o && Object.hasOwn(o, k) ? o[k] : undefined);
const iso = (t = Date.now()) => new Date(t).toISOString();
const str = (v, n) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, n);

/**
 * d: { S, store, ai, agent: () => connected agent or null, runner (src/runagent.mjs), normCompany, fundingInfo,
 *      effectiveTime, broadcast, json, body, log, isLoopbackAddr, fetch? }
 */
export function reputationService(d) {
  const { S } = d;
  S.reputation ||= {};
  const touch = () => d.store.touch();
  // nothing runs across a restart: a look-up that was running when Lookout closed is said so, and an agent's waits again
  for (const r of Object.values(S.reputation)) if (r?.running) { if (r.running.route === 'agent-run') r.request ||= { at: r.running.startedAt, by: 'person' }; r.note = { at: iso(), text: `Lookout was closed while the look-up was running.${r.request ? ' The request waits for your agent.' : ''}` }; delete r.running; touch(); }
  const changed = key => { touch(); d.broadcast('reputation', { key }); };
  const material = new Map(); // key -> the material Lookout read for the last brief, kept for an hour
  const keyOf = name => d.normCompany(str(name, 120));
  const displayName = name => { const n = str(name, 120); const c = d.store.company(n); if (c?.name) return c.name; const j = S.jobs.find(x => d.normCompany(x.company) === keyOf(n)); return j?.company || n; };
  const recOf = (name, make = false) => { const key = keyOf(name); let r = own(S.reputation, key); if (!r && make) r = S.reputation[key] = { name: displayName(name) }; return r || null; };
  const routeNow = () => { const a = d.agent(); return { route: routeFor({ agent: a, hasKey: !!S.settings.geminiKey, refused: S.settings.geminiSearchRefused }), agent: a?.name || null }; };
  const busy = () => Object.values(S.reputation).find(r => r?.running) || null;

  // ------------------------------------------------------------- what Lookout reads itself
  function rolesOf(key) { return S.jobs.filter(j => d.normCompany(j.company) === key); }
  function hiringHistory(key, name) {
    const jobs = rolesOf(key); const now = Date.now();
    const h = own(S.history, key);
    // roles the employer took down in the last 60 days (Lookout remembers them that long, to keep copies out)
    const takenDown = [...(d.store.closed?.values() || [])].filter(t => d.normCompany(t.company) === key).sort((a, b) => String(b.closedAt).localeCompare(String(a.closedAt))).map(t => ({ title: t.title, at: t.closedAt, id: jobs.some(j => j.id === t.id) ? t.id : null }));
    const reposted = jobs.filter(j => j.repostOf).map(j => ({ id: j.id, title: j.title, takenDownAt: j.repostOf, againAt: j.firstSeen }));
    const dates = [...jobs.map(j => j.postedAt || j.firstSeen), ...(h?.roles || []).map(r => r.at), h?.boardAt].filter(Boolean).map(x => String(x).slice(0, 10)).sort();
    const inWindow = (from, to) => (h?.roles || []).filter(r => { const t = Date.parse(r.at); return t >= now - to * 864e5 && t < now - from * 864e5; }).length;
    return { name, openNow: jobs.filter(j => !j.closedAt).length, newLast30: jobs.filter(j => Date.parse(j.firstSeen || 0) >= now - 30 * 864e5).length,
      takenDown, reposted, earliest: dates[0] || null, record: h ? { last3: inWindow(0, 91), from3to6: inWindow(91, 182) } : null };
  }
  function newsOf(key, name) {
    const c = d.store.company(name) || own(S.companies, key);
    const titles = new Map((S.funding || []).map(f => [f.url, f.title]));
    return (c?.funding || []).filter(f => webUrl(f.url)).map(f => ({ title: plain(titles.get(f.url) || [f.stage, f.amount].filter(Boolean).join(' ') || 'A funding report', 200), url: webUrl(f.url), date: normDate(String(f.publishedAt || '').slice(0, 10)), publisher: plain(f.publisher || hostName(f.url), 80) }))
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }
  /** Everything Lookout reads for a look-up: Hacker News (from the internet, not in test mode), its stored news, its own hiring history. */
  async function gather(name) {
    const key = keyOf(name); const hit = material.get(key);
    if (hit && Date.now() - hit.t < 36e5 && hit.m.hackerNews.ok) return hit.m;
    const n = displayName(name); const c = d.store.company(n);
    const { name: _, ...history } = hiringHistory(key, n);
    const m = { at: Date.now(), company: { name: n, website: webUrl(c?.website) || '', about: plain(c?.oneLiner || '', 300) },
      hackerNews: await readHackerNews(n, { fetchImpl: d.fetch || globalThis.fetch }), news: newsOf(key, n), hiringHistory: history };
    material.set(key, { t: Date.now(), m }); return m;
  }
  const lookoutRead = m => ({ hackerNews: { ok: !!m?.hackerNews?.ok, searched: m?.hackerNews?.searched || '', error: m?.hackerNews?.error || (m ? '' : 'Not read for this answer.'), items: (m?.hackerNews?.items || []).map(({ text, ...x }) => x) }, news: m?.news || [], at: m ? iso(m.at) : null });

  // ------------------------------------------------------------- saving an answer
  function keep(name, value, by, m) {
    const r = recOf(name, true);
    r.result = { ...value, by, at: iso(), lookout: lookoutRead(m) };
    delete r.request; delete r.note; delete r.running; // a run that saved shows its answer at once, while its program closes
    changed(keyOf(name));
  }

  // ------------------------------------------------------------- Gemini with Google Search (untested against the live service)
  async function viaGemini(name) {
    const r = recOf(name, true); const key = keyOf(name);
    r.running = { route: 'gemini', startedAt: iso() }; delete r.note; delete r.request; changed(key);
    try {
      const m = await gather(name);
      const a = await d.ai.searchAsk({ purpose: 'reputation', system: REPUTATION_SYSTEM, user: reputationUser(m) });
      const data = parseLoose(a.text);
      if (!data) throw Object.assign(new Error('Gemini\'s answer had no JSON in it.'), { kind: 'bad-output' });
      // Google's own list of the pages its search used, when the answer forgot some (grounding metadata)
      data.read = [...(Array.isArray(data.read) ? data.read : []), ...(a.sources || []).map(s => ({ name: s.title || hostName(s.uri), url: s.uri, via: 'search' }))];
      const v = validateReputation(data);
      if (!v.ok) throw Object.assign(new Error(v.refused), { kind: 'bad-output' });
      keep(name, v.value, { kind: 'gemini', name: 'Gemini', model: a.model || '' }, m);
      if (v.problems.length) d.log(`reputation: Gemini's answer for ${name}: ${v.problems.length} part(s) left out`);
    } catch (e) {
      const rr = recOf(name, true);
      // Google refusing the search tool (a free key): the "free key" state, with Google's own words
      if (e.kind === 'nosearch') { S.settings.geminiSearchRefused = { at: iso(), reason: plain(e.message, 300) }; delete rr.note; }
      else rr.note = { at: iso(), text: `Gemini could not look it up: ${plain(e.message, 300)}` };
      d.log('reputation: Gemini look-up failed', e.kind || '', plain(e.message, 200));
    } finally { const rr = recOf(name); if (rr?.running?.route === 'gemini') delete rr.running; changed(key); }
  }

  // ------------------------------------------------------------- a run of the person's agent that Lookout starts
  function viaRun(name) {
    const r = recOf(name, true); const key = keyOf(name);
    const run = d.runner.start({ purpose: 'reputation', company: r.name, prompt: runPrompt(r.name), onEnd: done => {
      const now = recOf(name, true); const saved = !!(now.result && Date.parse(now.result.at) >= Date.parse(done.startedAt));
      if (saved) done.status = 'saved';
      if (now.running?.runId === done.id) delete now.running;
      if (!saved && done.status !== 'cancelled') { now.request ||= { at: done.startedAt, by: 'person' }; now.note = { at: iso(), text: runSaid(done) }; }
      changed(key);
    } });
    r.running = { route: 'agent-run', runId: run.id, startedAt: run.startedAt, program: run.program }; changed(key);
    return run;
  }
  function runSaid(x) {
    const after = 'The request waits for your agent.'; const min = Math.max(1, Math.round(x.limitMs / 6e4));
    if (x.status === 'timeout') return `Lookout stopped ${x.program}'s run after ${min} minute${min === 1 ? '' : 's'}, the longest a run may take. ${after}`;
    if (x.status === 'error') return `${x.program} reported an error${x.note ? `: ${x.note.replace(/[.\s]+$/, '')}` : ''}. ${after}`;
    return `${x.program}'s run ended without saving a result. ${after}`;
  }

  // ------------------------------------------------------------- what the window shows
  function present(res, now = Date.now()) {
    if (!res) return null;
    const g = splitByAge(res.good, now), b = splitByAge(res.bad, now);
    const ai = res.read.filter(x => x.via !== 'lookout');
    return { by: res.by, at: res.at, nothingFound: res.nothingFound, couldNotSearch: res.couldNotSearch || null, good: g, bad: b, olderBefore: g.before, pay: res.pay, read: { lookout: res.lookout, ai },
      counts: { points: res.good.length + res.bad.length, older: g.older.length + b.older.length, pay: res.pay.length, pages: ai.length + (res.lookout?.hackerNews?.items?.length || 0) + (res.lookout?.news?.length || 0) } };
  }
  function viewOf(name) {
    const key = keyOf(name); const r = own(S.reputation, key); const rt = routeNow();
    const why = rt.route === 'agent' ? d.runner.check('reputation') : 'not the agent route';
    const state = r?.running ? 'wait' : r?.request ? 'waitagent' : r?.result ? (r.result.nothingFound ? 'none' : 'done') : rt.route === 'agent' || rt.route === 'gemini' ? 'ask' : rt.route;
    const other = busy();
    return { state, route: rt.route, agent: rt.agent, startsAgent: why === '', program: d.runner.programName(), refused: rt.route === 'free' ? S.settings.geminiSearchRefused?.reason || '' : '',
      request: r?.request || null, running: r?.running ? { route: r.running.route, startedAt: r.running.startedAt, program: r.running.program || '' } : null, note: r?.note || null,
      result: present(r?.result), busyWith: other && other !== r ? other.name : '' };
  }
  function companyPage(name) {
    const n = displayName(name); const key = keyOf(n); const c = d.store.company(n);
    const jobs = rolesOf(key).filter(j => !j.closedAt).sort((a, b) => d.effectiveTime(b) - d.effectiveTime(a));
    const f = d.fundingInfo(c);
    const founders = (c?.founders?.length ? c.founders : c?.contacts?.founders || []).filter(x => !x.caution && x.name).map(x => ({ name: x.name, role: x.role || '', source: webUrl(x.sources?.[0]?.url) }));
    return { name: n, key, known: !!(c || jobs.length), website: webUrl(c?.website) || '', about: plain(c?.oneLiner || '', 300), industry: plain(c?.industry || '', 80), teamSize: c?.teamSize || null,
      funding: f ? { label: f.label, url: webUrl(f.url), at: f.at || null, publisher: f.publisher || '' } : null, founders,
      openRoles: jobs.map(j => ({ id: j.id, title: j.title, location: j.location || '', country: j.country || '', type: j.type || '', postedAt: j.postedAt || null, precision: j.precision, firstSeen: j.firstSeen })),
      history: hiringHistory(key, n), searchLinks: searchLinks(n), reputation: viewOf(n) };
  }

  // ------------------------------------------------------------- the person's buttons
  async function lookup(name) {
    const n = str(name, 120); if (!n) throw new AgentError('Which company?');
    if (d.runner.settings().on) await d.runner.program(); // is the agent program on this computer (looked for at most every 10 minutes)
    const rt = routeNow();
    if (rt.route === 'noai') throw new AgentError('Looking up a company\'s reputation needs AI. Connect a Gemini key or your own agent in Settings, AI.');
    if (rt.route === 'free') throw new AgentError('Your Gemini key is a free one, and a free key cannot search the web. Use a paid key or connect your own agent in Settings, AI.');
    const b = busy(); if (b && keyOf(b.name) !== keyOf(n)) throw new AgentError(`Lookout is looking up ${b.name} now. One company at a time: try again when it is done.`, 409);
    const r = recOf(n, true); if (r.running) return viewOf(n);
    if (rt.route === 'gemini') { viaGemini(n).catch(e => d.log('reputation failed', e.message)); return viewOf(n); }
    r.request = { at: iso(), by: 'person' }; delete r.note;
    const s = d.runner.settings();
    if (s.on && s.reputation) { const why = d.runner.check('reputation'); if (why) r.note = { at: iso(), text: `${why} The request waits for your agent.` }; else viaRun(n); }
    changed(keyOf(n)); return viewOf(n);
  }
  function cancel(name) {
    const r = recOf(name); if (!r) return viewOf(name);
    if (r.running?.route === 'agent-run') d.runner.cancel(r.running.runId);
    if (r.running?.route !== 'gemini') { delete r.running; delete r.request; delete r.note; }
    changed(keyOf(name)); return viewOf(name);
  }

  // ------------------------------------------------------------- the agent's tools (src/agent.mjs merges them in)
  const tools = {
    reputation_requests: () => {
      const waiting = Object.values(S.reputation).filter(r => r?.request).sort((a, b) => String(a.request.at).localeCompare(String(b.request.at))).map(r => ({ company: r.name, askedAt: r.request.at, website: webUrl(d.store.company(r.name)?.website) || null }));
      return { total: waiting.length, waiting, note: waiting.length ? 'For each company, call get_reputation_brief, follow its instructions with your own web search, then call save_reputation. One company at a time.' : 'Nobody is waiting. The person can still ask you to look up a company: call get_reputation_brief with its name.' };
    },
    get_reputation_brief: async a => {
      const n = str(a.company, 120); if (!n) throw new AgentError('company is the company\'s name.');
      const m = await gather(n);
      return { company: m.company, waiting: !!recOf(n)?.request, instructions: REPUTATION_SYSTEM, question: reputationUser(m), answerFormat: ANSWER_SCHEMA,
        material: materialForAi(m), searchFirst: searchLinks(m.company.name).map(s => ({ site: s.name, search: s.url })),
        howToSave: 'First search the web for the company on each site in searchFirst and once on the whole web (rule 0). Then call save_reputation with company and your answer (good, bad, pay, read, nothingFound), every search and page listed in read. Lookout checks it: a point with no source address and date is left out, and so is any score or rating; "nothing found" with no search in read is refused. If you have no web search tool, call save_reputation with empty lists, couldNotSearch: true and reason.' };
    },
    save_reputation: (a, op, who) => {
      const n = str(a.company, 120); if (!n) throw new AgentError('company is the company\'s name.');
      const r0 = recOf(n); const kind = r0?.running?.route === 'agent-run' ? 'agent-run' : 'agent';
      const by = { kind, name: clientName(who?.title || who?.client), client: str(who?.client, 60) };
      // an agent with no web search says so, and the person is told that nothing was looked up
      if (a.couldNotSearch === true) {
        const reason = plain(a.reason, 300);
        if (!reason) throw new AgentError('Nothing was saved: with couldNotSearch, give reason, one sentence on why you could not search the web.');
        keep(n, { good: [], bad: [], pay: [], read: [], nothingFound: true, couldNotSearch: { reason } }, by, material.get(keyOf(n))?.m || null);
        return { saved: true, company: recOf(n).name, couldNotSearch: true, shown: 'The company\'s page in Lookout says your agent could not search the web, so nothing was looked up, with your reason.' };
      }
      const v = validateReputation(a);
      if (!v.ok) throw new AgentError(v.refused);
      // "nothing found" counts only after a search: the answer must name what was searched
      if (v.value.nothingFound && !v.value.read.some(x => x.via === 'search'))
        throw new AgentError('Nothing was saved: the answer says nothing was found, but its read list names no search. Search the web for the company on each site in searchFirst (Glassdoor, AmbitionBox, Indeed, Blind, Reddit, Hacker News) and once on the whole web, list each search and each page you opened in read with "via": "search", then call save_reputation again. If you have no web search tool, call save_reputation with company, couldNotSearch: true and reason instead.');
      const r = recOf(n, true);
      keep(n, v.value, by, material.get(keyOf(n))?.m || null);
      return { saved: true, company: r.name, good: v.value.good.length, bad: v.value.bad.length, pay: v.value.pay.length, pagesRead: v.value.read.length, nothingFound: v.value.nothingFound,
        leftOut: v.problems.length ? v.problems : undefined, shown: 'On the company\'s page in Lookout and in each of its roles, labelled as written by your agent, with your sources.' };
    },
  };

  // ------------------------------------------------------------- routes
  // (server.mjs passes its own test, which also knows the address of the person's tunnel)
  const ownPage = d.ownPage || (req => !!req.headers.origin && req.headers.origin === `http://${req.headers.host}`);
  async function route(req, res, m, p, url) {
    const fail = e => d.json(res, e.status || 400, { error: e.message });
    if (m === 'GET' && p === '/api/company') { const n = str(url.searchParams.get('name'), 120); if (!n) return d.json(res, 400, { error: 'Which company?' }), true; if (d.runner.settings().on) await d.runner.program(); return d.json(res, 200, companyPage(n)), true; }
    if (m === 'POST' && (p === '/api/reputation/lookup' || p === '/api/reputation/cancel')) {
      if (!ownPage(req)) return d.json(res, 403, { error: 'Only Lookout\'s own page can do this.' }), true;
      const b = await d.body(req).catch(() => ({}));
      try { return d.json(res, 200, p.endsWith('lookup') ? await lookup(b.company) : cancel(b.company)), true; } catch (e) { return fail(e), true; }
    }
    if (m === 'GET' && p === '/api/agent-runs') return d.json(res, 200, await d.runner.overview(url.searchParams.get('all') === '1' ? -1 : 0)), true;
    if (m === 'POST' && p === '/api/agent-runs/settings') {
      // the person's own page on this computer only: an agent can never turn on or widen its own runs
      if (!d.isLoopbackAddr(req.socket.remoteAddress) || !ownPage(req)) return d.json(res, 403, { error: 'Only Lookout\'s own page on this computer can change this.' }), true;
      const b = await d.body(req).catch(() => ({}));
      try { await d.runner.program(b.on === true); d.runner.set(b); touch(); return d.json(res, 200, await d.runner.overview()), true; } catch (e) { return fail(e), true; }
    }
    return false;
  }
  // Clear (Settings, Your data): everything looked up goes, except a look-up that is running now. Undo puts it back.
  const take = () => structuredClone(S.reputation);
  const put = v => { S.reputation = v && typeof v === 'object' ? v : {}; };
  const clear = () => { for (const k of Object.keys(S.reputation)) { const r = S.reputation[k]; if (r?.running) { delete r.result; delete r.note; } else delete S.reputation[k]; } };
  const count = () => Object.values(S.reputation).filter(r => r?.result).length;
  return { route, tools, lookup, cancel, viewOf, companyPage, take, put, clear, count, gather };
}

/** The task given to an agent program Lookout starts. The company's name is the only thing from outside, and it is cleaned. */
export function runPrompt(company) {
  const n = String(company || '').replace(/["\r\n\t`\\]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return [
    'Lookout, the job search app on this computer, started you for one task.',
    '',
    `Task: look up the reputation of the company "${n}" as a place to work, following Lookout's reputation playbook:`,
    `1. Call the Lookout tool get_reputation_brief with company "${n}". It gives the instructions, the answer format and the material Lookout already read.`,
    '2. Search the web with WebSearch for the company on each site the brief names in searchFirst, and once on the whole web, then open the pages about working there with WebFetch, following those instructions. Do not save before you have searched.',
    '3. Call the Lookout tool save_reputation once, with company and your answer, every search you ran and page you read listed in read.',
    '',
    'Use only get_reputation_brief, save_reputation, WebSearch and WebFetch. Do nothing else. When save_reputation has answered, reply with one short line and stop.',
  ].join('\n');
}
