// Applicant-tracking-system detection and polling. Polling a company's own ATS is the
// fastest trustworthy signal: the posting appears there before any aggregator copies it.
import { getText, getJson, htmlToText, toIso, precisionOf, decodeEntities, pool } from './util.mjs';
import { inferType } from './enrich.mjs';

const DETECT = [
  ['greenhouse', /(?:boards|job-boards)(?:-api)?\.greenhouse\.io\/(?:embed\/job_board(?:\/js)?\?for=|v1\/boards\/)?([A-Za-z0-9_-]+)/i],
  ['lever', /jobs\.lever\.co\/([A-Za-z0-9_.-]+)/i],
  ['ashby', /jobs\.ashbyhq\.com\/([A-Za-z0-9_.%-]+)/i],
  ['workable', /apply\.workable\.com\/(?!api)([A-Za-z0-9_-]+)/i],
  ['smartrecruiters', /(?:careers|jobs)\.smartrecruiters\.com\/([A-Za-z0-9_-]+)/i],
  ['recruitee', /([A-Za-z0-9-]+)\.recruitee\.com/i],
  ['workday', /\/\/((?:wd\d+\.)?myworkdaysite\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?recruiting\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+)/i, m => m[1].replace(/\/(?:[a-z]{2}-[A-Z]{2}\/)?recruiting\//, '/')],
  ['oracle', /\/\/([a-z0-9-]+\.fa(?:\.[a-z0-9-]+)*\.oraclecloud\.com)\/hcmUI\/CandidateExperience\/[a-z]{2}(?:-[A-Z]{2})?\/sites\/([A-Za-z0-9_]+)/i, m => `${m[1].toLowerCase()}/${m[2]}`],
  ['wellfound', /\/\/(?:www\.)?wellfound\.com\/company\/([A-Za-z0-9_-]{2,80})/i], // read only when its experimental switch is on
];
const BAD_SLUGS = new Set(['embed', 'js', 'api', 'v1', 'jobs', 'careers', 'static', 'assets', 'www', 'boards', 'job_board', 'cdn']);

export function detectInText(text) {
  for (const [provider, re, build] of DETECT) {
    const m = String(text).match(re);
    if (m && build) return { provider, board: build(m) };
    if (m && m[1] && !BAD_SLUGS.has(m[1].toLowerCase())) return { provider, board: decodeURIComponent(m[1]).replace(/\.$/, '') };
  }
  return null;
}

/** Look at the company site + its careers pages and find which ATS it uses. */
export async function detectAts(website, nameHint = '') {
  if (!website) return null;
  const origin = new URL(website).origin;
  for (const p of ['', '/careers', '/jobs', '/careers/', '/company/careers', '/join', '/join-us']) {
    try {
      const r = await getText(origin + p, { timeout: 9000, conditional: false, companySite: true, headers: { accept: 'text/html' } });
      const hit = detectInText(r.url) || detectInText(r.body);
      if (hit) return hit;
    } catch { }
  }
  // No guessing board names from the company name: generic names ("elite", "orchestra") belong to
  // unrelated companies. A board counts only when the company's own site links to it.
  return null;
}

/** The address a platform's boards are all asked at ('' where every company has its own, or it is read another way). */
export const boardHost = provider => ({ greenhouse: 'boards-api.greenhouse.io', lever: 'api.lever.co', ashby: 'api.ashbyhq.com', workable: 'apply.workable.com', smartrecruiters: 'api.smartrecruiters.com' })[provider] || '';
/** Fetch all current postings of one ATS board as normalized postings (minus `source`). */
export async function fetchBoard({ provider, board, company, known, state }) {
  const b = encodeURIComponent(board);
  if (provider === 'greenhouse') {
    // A big company's whole board with every description runs to megabytes (Stripe's: 2 MB); the list alone is
    // tens of kilobytes. After the first full read, read the list and fetch descriptions only for roles not
    // seen before. Many new roles at once (a big hiring push, or days away) make one full read the cheaper choice again:
    // each description is a request of its own, and those leave a fifth of a second apart (src/hosts.mjs).
    const light = !!(state?.full && known);
    const { data } = await getJson(`https://boards-api.greenhouse.io/v1/boards/${b}/jobs${light ? '' : '?content=true'}`, { timeout: 15000 });
    const jobs = data.jobs || [];
    if (light) {
      const fresh = jobs.filter(j => j.absolute_url && !known(j.absolute_url, j.title));
      if (fresh.length > 12) { state.full = false; return fetchBoard({ provider, board, company, known, state }); }
      const detail = new Map();
      await pool(fresh, 4, async j => { try { detail.set(j.id, (await getJson(`https://boards-api.greenhouse.io/v1/boards/${b}/jobs/${j.id}`, { timeout: 15000, conditional: false })).data); } catch { } });
      for (const j of jobs) { const d = detail.get(j.id); if (d) Object.assign(j, { content: d.content, first_published: d.first_published || j.first_published }); }
    } else if (state) state.full = true;
    return jobs.map(j => ({
      sourceJobId: `gh:${board}:${j.id}`, title: j.title, company: company || j.company_name || board,
      url: j.absolute_url, location: j.location?.name || '', description: htmlToText(j.content || ''),
      // Greenhouse only exposes updated_at; first_published exists on newer boards.
      postedAt: toIso(j.first_published || j.updated_at), precision: j.first_published ? 'minute' : 'date',
    }));
  }
  if (provider === 'lever') {
    const { data } = await getJson(`https://api.lever.co/v0/postings/${b}?mode=json`, { timeout: 15000 });
    return (Array.isArray(data) ? data : []).map(j => ({
      sourceJobId: `lever:${board}:${j.id}`, title: j.text, company: company || board, url: j.hostedUrl, applyUrl: j.applyUrl,
      location: [j.categories?.location, ...(j.categories?.allLocations || [])].filter(Boolean).join('; '),
      typeHint: j.categories?.commitment || '', remote: j.workplaceType === 'remote' ? true : undefined,
      description: [j.descriptionPlain, ...(j.lists || []).map(l => `${l.text}\n${htmlToText(l.content)}`), j.additionalPlain].filter(Boolean).join('\n\n'),
      postedAt: toIso(j.createdAt), precision: 'minute', salary: j.salaryRange ? `${j.salaryRange.currency || ''} ${j.salaryRange.min}–${j.salaryRange.max} ${j.salaryRange.interval || ''}`.trim() : '',
    }));
  }
  if (provider === 'ashby') {
    const { data } = await getJson(`https://api.ashbyhq.com/posting-api/job-board/${b}?includeCompensation=true`, { timeout: 15000 });
    return (data.jobs || []).filter(j => j.isListed !== false).map(j => ({
      sourceJobId: `ashby:${board}:${j.id || j.jobUrl}`, title: j.title, company: company || board, url: j.jobUrl, applyUrl: j.applyUrl,
      location: [j.location, ...(j.secondaryLocations || []).map(l => l.location)].filter(Boolean).join('; '),
      remote: j.isRemote, typeHint: j.employmentType || '', description: j.descriptionPlain || htmlToText(j.descriptionHtml || ''),
      postedAt: toIso(j.publishedAt), precision: precisionOf(j.publishedAt), salary: j.compensation?.compensationTierSummary || '',
    }));
  }
  if (provider === 'workable') {
    const { data } = await getJson(`https://apply.workable.com/api/v1/widget/accounts/${b}?details=true`, { timeout: 15000 });
    return (data.jobs || []).map(j => ({
      sourceJobId: `workable:${board}:${j.shortcode}`, title: j.title, company: company || data.name || board, url: j.url || j.shortlink,
      location: [j.city, j.state, j.country].filter(Boolean).join(', '), remote: j.telecommuting, typeHint: j.employment_type || '',
      description: htmlToText(j.description || ''), postedAt: toIso(j.published_on || j.created_at), precision: precisionOf(j.published_on || j.created_at),
    }));
  }
  if (provider === 'smartrecruiters') {
    const { data } = await getJson(`https://api.smartrecruiters.com/v1/companies/${b}/postings?limit=100`, { timeout: 15000 });
    const all = data.content || [], complete = typeof data.totalFound === 'number' && data.totalFound <= all.length;
    const posting = j => ({
      sourceJobId: `sr:${board}:${j.id}`, title: j.name, company: company || j.company?.name || board, url: `https://jobs.smartrecruiters.com/${board}/${j.id}`,
      location: [j.location?.city, j.location?.region, j.location?.country].filter(Boolean).join(', '), remote: j.location?.remote,
      typeHint: j.typeOfEmployment?.label || '', levelHint: j.experienceLevel?.label || j.experienceLevel?.id || '', description: `${j.department?.label || ''} ${j.function?.label || ''}`.trim(),
      postedAt: toIso(j.releasedDate), precision: 'minute',
    });
    const out = Object.assign(all.map(posting), { complete }); if (complete || !state) return out;
    return internWalk(out, state, { size: 100, known, url: j => posting(j).url, title: j => j.name, hint: j => j.typeOfEmployment?.label, take: async j => posting(j),
      list: async offset => (await getJson(`https://api.smartrecruiters.com/v1/companies/${b}/postings?limit=100&offset=${offset}`, { timeout: 15000, conditional: false })).data.content || [] });
  }
  if (provider === 'recruitee') {
    const { data } = await getJson(`https://${b}.recruitee.com/api/offers/`, { timeout: 15000 });
    return (data.offers || []).map(j => ({
      sourceJobId: `recruitee:${board}:${j.id}`, title: j.title, company: company || j.company_name || board, url: j.careers_url,
      location: j.location || [j.city, j.country].filter(Boolean).join(', '), remote: j.remote, typeHint: j.employment_type_code || '', levelHint: j.experience_code || '',
      description: htmlToText(`${j.description || ''}\n${j.requirements || ''}`), postedAt: toIso((j.published_at || j.created_at || '').replace(' UTC', 'Z').replace(' ', 'T')), precision: 'minute',
    }));
  }
  if (provider === 'yc') {
    // YC company profile embeds that company's Work at a Startup postings.
    const { body } = await getText(`https://www.ycombinator.com/companies/${b}`, { timeout: 15000, headers: { accept: 'text/html' } });
    const m = body.match(/data-page="([^"]+)"/); if (!m) return [];
    const page = JSON.parse(decodeEntities(m[1])); const c = page.props?.company || {};
    return (page.props?.jobPostings || []).map(j => ({
      sourceJobId: `yc:${j.id}`, title: j.title, company: company || j.companyName || c.name, url: new URL(j.url, 'https://www.ycombinator.com').href,
      companyUrl: c.website || '', location: j.location || '', typeHint: j.type || '',
      description: [j.prettyRole, j.roleSpecificType, j.minExperience && `Experience: ${j.minExperience}`, j.salaryRange && `Salary: ${j.salaryRange}`, j.equityRange && `Equity: ${j.equityRange}`, j.visa, c.one_liner].filter(Boolean).join('\n'),
      skills: (j.skills || []).map(s => ({ name: typeof s === 'string' ? s : s.name, group: 'Listed' })), salary: j.salaryRange || '',
      postedAt: toIso(j.createdAt || j.created_at), precision: precisionOf(j.createdAt || j.created_at),
      companyMeta: { yc: j.companyBatchName || c.batch_name, funded: true, ycSlug: board, website: c.website },
    }));
  }
  if (provider === 'workday' || provider === 'oracle') return pagedBoard(provider, board, company, known, state);
  if (provider === 'wellfound') {
    // Experimental and off unless switched on (see EXPERIMENTAL.md). One plain request for the company's public jobs page,
    // under Lookout's own name. If Wellfound answers with a browser check, that is the answer: nothing is retried or disguised.
    const { body } = await getText(`https://wellfound.com/company/${b}/jobs`, { timeout: 15000, conditional: false, headers: { accept: 'text/html' } });
    return parseWellfound(body, board, company);
  }
  throw new Error(`Unsupported ATS ${provider}`);
}

export const ATS_PROVIDERS = ['greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee', 'yc', 'workday', 'oracle', 'wellfound'];

/**
 * The roles a Wellfound company page lists for that company (title, place, pay, link; the page carries no description).
 * Roles of other companies the page suggests are left out. Throws when the page is not a normal company page.
 */
export function parseWellfound(html, slug, company) {
  const m = String(html).match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) { const e = new Error(/captcha|Just a moment|cf-chl|Security Check|Access denied|verify you are human/i.test(String(html).slice(0, 6000)) ? 'Wellfound asked for a browser check; not read' : 'Wellfound sent a page Lookout does not understand'); e.status = 429; throw e; }
  const data = JSON.parse(m[1])?.props?.pageProps?.apolloState?.data || {};
  const want = String(slug).toLowerCase();
  const coKey = Object.keys(data).find(k => k.startsWith('Startup:') && String(data[k]?.slug || '').toLowerCase() === want);
  if (!coKey) return [];
  const co = data[coKey];
  return Object.values(data).filter(j => j?.__typename === 'JobListing' && j.startup?.__ref === coKey && j.id && j.title).map(j => ({
    sourceJobId: `wellfound:${j.id}`, title: j.title, company: company || co.name || slug,
    url: `https://wellfound.com/jobs/${j.id}${j.slug ? `-${j.slug}` : ''}`, companyUrl: /wellfound\.com/i.test(co.companyUrl || '') ? '' : co.companyUrl || '',
    location: [...(j.locationNames || []), j.remote ? 'Remote' : ''].filter(Boolean).join('; '), remote: !!j.remote, salary: j.compensation || '',
    description: [co.highConcept, j.compensation && `Compensation: ${j.compensation}`].filter(Boolean).join('\n'),
    postedAt: j.liveStartAt ? new Date(j.liveStartAt * 1000).toISOString() : null, precision: 'date',
  }));
}

// ── Workday (myworkdaysite.com) and Oracle Cloud recruiting ───────────────────────────────────────
// Both list a company's roles newest first, a page at a time, without descriptions. Each poll reads the
// newest pages until it meets roles it already has, then keeps walking older pages where the last poll
// stopped, fetching full details for at most DETAIL_BUDGET new roles. Big employers fill in over a few polls.
// Workday's main domain (myworkdayjobs.com) answers automated requests with a security check, so it is not
// polled; only the myworkdaysite.com tenants that answer normally are.
const DETAIL_BUDGET = 20;
const BLOCKED = /Security Check|Enable JavaScript and cookies|cf-chl|Just a moment/i;
async function fetchJson(url, { method = 'GET', body } = {}) {
  const r = await fetch(url, { method, headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36', accept: 'application/json', 'accept-language': 'en', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
  const text = await r.text();
  if (!r.ok || BLOCKED.test(text.slice(0, 2000)) && !text.trimStart().startsWith('{')) { const e = new Error(BLOCKED.test(text) ? 'this careers site asks for a browser security check; not polled' : `HTTP ${r.status}`); e.status = r.status || 429; throw e; }
  return JSON.parse(text);
}
const daysAgo = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10) + 'T00:00:00.000Z';
function workdayPosted(s = '') { // "Posted Today", "Posted Yesterday", "Posted 3 Days Ago", "Posted 30+ Days Ago"
  if (/today/i.test(s)) return daysAgo(0); if (/yesterday/i.test(s)) return daysAgo(1);
  const n = s.match(/(\d+)\+?\s*day/i); return n ? daysAgo(Number(n[1])) : null;
}
const PLATFORM = {
  workday: board => {
    const [host, tenant, site] = board.split('/'); const api = `https://${host}/wday/cxs/${tenant}/${site}`;
    return {
      size: 20,
      list: async offset => ((await fetchJson(`${api}/jobs`, { method: 'POST', body: { appliedFacets: {}, limit: 20, offset, searchText: '' } })).jobPostings || []),
      url: p => `https://${host}/recruiting/${tenant}/${site}${p.externalPath}`, title: p => p.title,
      detail: async (p, company) => {
        const i = (await fetchJson(`${api}${p.externalPath}`)).jobPostingInfo || {};
        return { sourceJobId: `wd:${tenant}:${i.jobReqId || p.externalPath}`, title: i.title || p.title, company, location: i.location || p.locationsText || '', typeHint: i.timeType || '', description: htmlToText(i.jobDescription || ''), postedAt: i.startDate ? `${String(i.startDate).slice(0, 10)}T00:00:00.000Z` : workdayPosted(p.postedOn), precision: 'date' };
      },
    };
  },
  oracle: board => {
    const [host, site] = board.split('/'); const api = `https://${host}/hcmRestApi/resources/latest`;
    return {
      size: 25,
      list: async offset => ((await fetchJson(`${api}/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList.secondaryLocations&finder=findReqs;siteNumber=${site},limit=25,offset=${offset},sortBy=POSTING_DATES_DESC`)).items?.[0]?.requisitionList || []),
      url: p => `https://${host}/hcmUI/CandidateExperience/en/sites/${site}/job/${p.Id}`, title: p => p.Title,
      detail: async (p, company) => {
        const d = (await fetchJson(`${api}/recruitingCEJobRequisitionDetails?expand=all&onlyData=true&finder=ById;Id=%22${encodeURIComponent(p.Id)}%22,siteNumber=${site}`)).items?.[0] || {};
        const posted = d.ExternalPostedStartDate || p.PostedDate;
        return { sourceJobId: `oracle:${host}:${p.Id}`, title: d.Title || p.Title, company, location: [p.PrimaryLocation, p.WorkplaceType].filter(Boolean).join(' · ') || d.PrimaryLocation || '', typeHint: d.JobSchedule || p.JobSchedule || '', levelHint: d.JobLevel || '', description: htmlToText([d.ExternalDescriptionStr, d.ExternalResponsibilitiesStr, d.ExternalQualificationsStr].filter(Boolean).join('\n')), postedAt: toIso(posted), precision: /T\d/.test(posted || '') ? 'minute' : 'date' };
      },
    };
  },
};
/** How the links of a board's roles start, for the boards read a page at a time; '' for the others. */
export const boardPrefix = (provider, board) => (PLATFORM[provider] ? PLATFORM[provider](board).url({ externalPath: '', Id: '' }) : provider === 'smartrecruiters' ? `https://jobs.smartrecruiters.com/${board}/` : '');
const WALK_EVERY = 864e5, WALK_PAGES = 5, WALK_STEP = 0.9, WALK_MOST = 10000;
/**
 * A board read a page at a time says at once only what is newest. So its whole list is walked once a day, a few pages a
 * poll, for its internships: they are kept for as long as the employer lists them, however old (R-4.1-22), and these boards
 * have no shorter list of them (their search word "intern" also finds "internal"). Rows are read by their titles; only an
 * internship not known yet has its details asked for. Adds to `out` its new internships, `listed` (the links of every
 * internship seen) and, at the end of a walk, `walked` (when it began). Pages overlap a little: a role taken down meanwhile
 * moves the rest up. A walk that fails goes on from the same page at the next poll.
 */
async function internWalk(out, state, { size, list, url, title, hint = () => '', take, known = () => false, gap = 250 }) {
  out.listed = []; const w = state.interns ||= {}; if (w.next === undefined && Date.now() - (w.at || 0) < WALK_EVERY) return out;
  if (w.next === undefined) Object.assign(w, { next: 0, began: Date.now() });
  try {
    for (let i = 0; i < WALK_PAGES; i++) {
      const page = await list(w.next);
      for (const row of page) {
        if (inferType(title(row) || '', hint(row)) !== 'Internship') continue; const u = url(row); out.listed.push(u);
        if (known(u, title(row)) || out.some(p => p.url === u)) continue;
        try { out.push({ ...(await take(row)), url: u }); } catch (e) { if (e.status === 429) throw e; } // (one role's page failing is no reason to stop)
        await new Promise(r => setTimeout(r, gap));
      }
      if (page.length < size || w.next + size >= WALK_MOST) { out.walked = w.began; w.at = w.began; delete w.next; delete w.began; break; }
      w.next += Math.floor(size * WALK_STEP); await new Promise(r => setTimeout(r, gap));
    }
  } catch { } // the board itself was read, and the walk goes on from this page next time
  return out;
}
async function pagedBoard(provider, board, company, known = () => false, state = {}) {
  const P = PLATFORM[provider](board); const out = []; let budget = DETAIL_BUDGET;
  const take = async page => { // returns true when every role on the page is stored or already known
    let done = true;
    for (const p of page) {
      const url = P.url(p); if (known(url, P.title(p))) continue;
      if (budget <= 0) { done = false; continue; }
      budget--; try { out.push({ ...(await P.detail(p, company || board)), url }); } catch (e) { if (e.status === 429) throw e; done = false; }
      await new Promise(r => setTimeout(r, 250));
    }
    return done;
  };
  // 1. newest roles first, until a page holds nothing new
  for (let off = 0; off < P.size * 5 && budget > 0; off += P.size) {
    const page = await P.list(off); if (!page.length) { state.end = true; break; }
    const fresh = page.some(p => !known(P.url(p), P.title(p))); await take(page);
    if (!fresh) break;
  }
  // 2. carry on into older roles where the last poll stopped
  for (let off = Math.max(state.next || 0, P.size); !state.end && budget > 0 && off < 600; off += P.size) {
    const page = await P.list(off); if (!page.length) { state.end = true; break; }
    if (await take(page)) state.next = off + P.size; else break;
  }
  return internWalk(out, state, { size: P.size, known, url: P.url, title: P.title, list: P.list, take: p => P.detail(p, company || board) });
}
