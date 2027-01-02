// Logic checks that need no window: take-down detection, closures in the store, "may not be real" labels,
// LinkedIn's open/closed reading and its pass (on made-up LinkedIn pages; no request leaves the computer).
import fs from 'node:fs';
import { recorder, startServer, removeDir, testPort, api } from './lib.mjs';
import { makeData } from './fixture.mjs';
import { diffListing, CLOSE_AFTER, CLOSE_AFTER_BULK } from '../src/listing.mjs';
import { Store } from '../src/store.mjs';
import { assessListing } from '../src/doubt.mjs';
import { fingerprint } from '../src/dedupe.mjs';
import { matches } from '../public/filters.mjs';

// Nothing here leaves the computer: a request to anywhere else that a check forgot to replace is refused, not sent.
{ const send = globalThis.fetch; globalThis.fetch = async (u, o) => { if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(String(u?.url || u))) throw new Error(`a check tried to ask ${u?.url || u}`); return send(u, o); }; }

const { check, done } = recorder('Logic (no window)');

// 1. a board's list compared with the last one
{
  const b = {}; const t0 = 1_000_000_000_000; const S = (...a) => new Set(a);
  let r = diffListing(b, S('a', 'b', 'c', 'd', 'e'), t0); check('first read closes nothing', r.close.length === 0);
  r = diffListing(b, S('a', 'b', 'c', 'd'), t0 + 60e3); check('missing once is not enough', r.close.length === 0 && !!b.missing.e);
  r = diffListing(b, null, t0 + 60e3 + CLOSE_AFTER - 1); check('"unchanged" before the wait closes nothing', r.close.length === 0);
  r = diffListing(b, null, t0 + 60e3 + CLOSE_AFTER); check('missing past the wait closes it', r.close.join() === 'e' && !b.missing.e);
  diffListing(b, S('a', 'b', 'c', 'd', 'f'), t0 + 2 * CLOSE_AFTER); diffListing(b, S('a', 'b', 'c', 'd'), t0 + 2 * CLOSE_AFTER + 60e3);
  r = diffListing(b, S('a', 'b', 'c', 'd', 'f'), t0 + 3 * CLOSE_AFTER + 60e3); check('coming back clears it', r.close.length === 0 && !b.missing.f);
  const c = {}; diffListing(c, S('a', 'b', 'c', 'd', 'e', 'f'), t0); diffListing(c, S(), t0 + 60e3);
  r = diffListing(c, null, t0 + 60e3 + CLOSE_AFTER); check('a board emptying at once waits longer', r.close.length === 0);
  r = diffListing(c, null, t0 + 60e3 + CLOSE_AFTER_BULK); check('...and then closes them', r.close.length === 6);
}

// 2. closures in the store, on made-up data
const { dir, ids } = await makeData();
try {
  const store = new Store(dir); await store.load();
  const S = store.state;
  check('made-up data loads', S.jobs.length >= 60, `${S.jobs.length} roles`);
  const untracked = S.jobs.find(j => !store.tracked(j.id) && !Object.values(ids).flat().includes(j.id));
  const n0 = S.jobs.length;
  check('closing an untracked role removes it', store.closeJob(untracked) === 'removed' && !store.byId.has(untracked.id) && S.jobs.length === n0 - 1, `${untracked.company} · ${untracked.title}`);
  const copy = { source: 'gh:somebody/list', description: untracked.description, title: untracked.title, company: untracked.company, url: 'https://lists.example/copy-1', location: untracked.location, postedAt: new Date().toISOString(), precision: 'minute' };
  const r1 = store.ingest(copy); check("another site's copy of it stays out", !r1.job && r1.closed === true);
  const same = { source: 'ats', description: untracked.description, title: untracked.title, company: untracked.company, url: untracked.url, location: untracked.location, postedAt: untracked.postedAt, precision: untracked.precision };
  const r2 = store.ingest(same); check('the employer listing the same link again brings it back', !!r2.job && r2.isNew && !r2.job.repostOf && !store.closed.has(untracked.id));
  store.closeJob(r2.job);
  const r3 = store.ingest({ ...same, url: same.url + '-again', postedAt: new Date().toISOString(), precision: 'minute' });
  check('the employer posting it again under a new link is noted as a re-post', !!r3.job && !!r3.job.repostOf);
  const d3 = r3.job && assessListing(r3.job); check('...and labelled', d3?.level === 'some' && /took it down/.test(d3.reasons.join(' ')), d3?.reasons?.[0]);
  const tracked = store.byId.get(ids.tracked[0]);
  check('closing a role in the pipeline keeps it, marked closed', store.closeJob(tracked) === 'marked' && store.byId.has(tracked.id) && !!tracked.closedAt);
  check('a closed role is out of every list and alert', !matches(tracked, {}, {}));
  check('listed again, it reopens', store.reopen(tracked) && !tracked.closedAt && !store.closed.has(tracked.id));
  store.closeJob(S.jobs.find(j => !store.tracked(j.id) && j.id !== ids.pool && j.id !== ids.plain));
  store.touch(); await store.save(); const closedN = store.closed.size; store.db?.close();
  const store2 = new Store(dir); await store2.load();
  check('remembered closures survive a restart', store2.closed.size === closedN && closedN >= 2, `${store2.closed.size} remembered`);

  // 3. "may not be a real opening"
  const pool = store2.byId.get(ids.pool); const dp = assessListing(pool);
  check('a talent pool is labelled strongly', dp?.level === 'strong', dp?.reasons?.[0]);
  check('...and hidden unless asked for', !matches({ ...pool, doubt: dp }, {}, {}) && matches({ ...pool, doubt: dp }, { showDoubtful: true }, {}));
  check('a plain role is not labelled', !assessListing(store2.byId.get(ids.plain)));
  let labelled = 0; for (const j of store2.state.jobs) if (assessListing(j, { sameTitle: store2.dedupe.byFp.get(fingerprint(j))?.length || 1 })) labelled++;
  check('ordinary made-up roles are not labelled', labelled <= 2, `${labelled} of ${store2.state.jobs.length} labelled`);
  store2.db?.close();
} finally { fs.rmSync(dir, { recursive: true, force: true }); }

// 4. LinkedIn, on made-up pages shaped like LinkedIn's public ones
{
  const OPEN = '<section class="top-card-layout"><div class="top-card-layout__cta-container"><a class="top-card-layout__cta top-card-layout__cta--primary">Apply</a><button class="topcard-save-job">Save</button></div></section><div class="show-more-less-html__markup">Build things.</div>';
  const CLOSED = '<section class="top-card-layout"><div class="top-card-layout__cta-container"><figure class="closed-job"><span>No longer accepting applications</span></figure></div></section>';
  const CHANGED = OPEN.replace(/top-card-layout__cta(?![\w-])|topcard-save-job/g, 'x-renamed');
  const { pageOpen, linkedinId } = await import('../src/linkedin.mjs');
  check('LinkedIn: an open page reads open', pageOpen(OPEN) === true);
  check('LinkedIn: a closed page reads closed', pageOpen(CLOSED) === false);
  check('LinkedIn: any other page reads unknown', pageOpen('<html><body>Sign in</body></html>') === null);
  check('LinkedIn: ids from links', linkedinId('https://www.linkedin.com/jobs/view/4400000001') === '4400000001' && linkedinId('https://www.linkedin.com/jobs/view/software-intern-at-x-4400000001/?trk=1') === '4400000001' && linkedinId('https://example.com/jobs/view/1') === null);

  const card = (id, t) => `<li><div data-entity-urn="urn:li:jobPosting:${id}"><h3 class="base-search-card__title">${t}</h3><h4 class="base-search-card__subtitle">Quillfeather Labs</h4><span class="job-search-card__location">Pune</span><time datetime="2026-11-17">${id.slice(-1)} minutes ago</time></div></li>`;
  let pages = {}; let requests = 0; const realFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    requests++; const u = String(url);
    const body = u.includes('/search?') ? (u.includes('start=0') ? ['4400001001', '4400001002', '4400001003'].map(id => card(id, 'Software Intern ' + id)).join('') : '') : pages[u.match(/jobPosting\/(\d+)/)?.[1]] ?? '';
    return new Response(body, { status: 200, headers: { 'content-type': 'text/html' } });
  };
  try {
    const { linkedin } = await import('../src/linkedin.mjs');
    const settings = { linkedinSearches: [{ keywords: 'software intern', location: 'India' }] };
    const due = n => ['https://www.linkedin.com/jobs/view/4400002001', 'https://www.linkedin.com/jobs/view/4400002002'].slice(0, n);
    pages = { 4400001001: OPEN, 4400001002: CLOSED, 4400001003: OPEN, 4400002001: OPEN, 4400002002: CLOSED };
    let cursor = { pass: 1 };
    let r = await linkedin({ settings, cursor, due });
    check('LinkedIn pass: new roles that are open are kept', r.map(p => p.sourceJobId).join() === 'linkedin:4400001001,linkedin:4400001003', r.map(p => p.sourceJobId).join());
    check('LinkedIn pass: a new role already closed is skipped and remembered', cursor.closedIds?.includes('4400001002'));
    check('LinkedIn pass: stored roles are looked at again', r.checked.length === 2);
    check('LinkedIn pass: the closed stored role is reported', r.closed.join() === 'https://www.linkedin.com/jobs/view/4400002002' && r.closedBy === 'linkedin');
    const before = requests; pages = { 4400001001: OPEN, 4400001003: OPEN };
    r = await linkedin({ settings, cursor: { ...cursor, pass: 1 }, known: u => /4400001001|4400001003/.test(u), due: () => [] });
    check('LinkedIn pass: a role found closed is not read again', r.length === 0 && requests - before === 1, `${requests - before} request(s)`);
    pages = { 4400001001: CHANGED, 4400001002: CHANGED, 4400001003: CHANGED, 4400002001: CHANGED, 4400002002: CHANGED };
    cursor = { pass: 1 };
    r = await linkedin({ settings, cursor, due });
    check('LinkedIn changed its pages: nothing is closed', r.closed.length === 0 && r.checked.length === 0);
    check('LinkedIn changed its pages: every new role is kept', r.length === 3);
    const none = await linkedin({ settings: { linkedinSearches: [] }, due: () => { throw new Error('should not be asked'); } });
    check('no LinkedIn searches: no LinkedIn traffic', Array.isArray(none) && none.length === 0);
    // since 3.0.0 there are no searches built in: settings with no searches at all read nothing either
    let asked = 0; const liFetch = globalThis.fetch; globalThis.fetch = async () => { asked++; throw new Error('should not be asked'); };
    const unset = await linkedin({ settings: {}, due: () => { throw new Error('should not be asked'); } }); globalThis.fetch = liFetch;
    check('no searches saved at all: no built-in searches, no LinkedIn traffic', Array.isArray(unset) && unset.length === 0 && asked === 0);
  } finally { globalThis.fetch = realFetch; }
}

// 5. experimental sources: off unless switched on, and Wellfound read at a person's pace (made-up page, no request sent)
{
  const { boardAllowed, boardInterval, WELLFOUND_EVERY } = await import('../src/discovery.mjs');
  const { parseWellfound, detectInText } = await import('../src/ats.mjs');
  check('experimental: YC and Wellfound boards are not read by default', !boardAllowed({ provider: 'yc' }, {}) && !boardAllowed({ provider: 'wellfound' }, {}) && !boardAllowed({ provider: 'wellfound' }, undefined));
  check('experimental: each is read only with its own switch on', boardAllowed({ provider: 'yc' }, { ycSite: true }) && !boardAllowed({ provider: 'wellfound' }, { ycSite: true }) && boardAllowed({ provider: 'wellfound' }, { wellfound: true }) && !boardAllowed({ provider: 'yc' }, { wellfound: true }));
  check('experimental: "on" must be exactly true', !boardAllowed({ provider: 'yc' }, { ycSite: 'yes' }) && !boardAllowed({ provider: 'wellfound' }, { wellfound: 1 }));
  check('every other board is unaffected', ['greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee', 'workday', 'oracle'].every(p => boardAllowed({ provider: p }, {})));
  check('Wellfound: a company is read at most every six hours, even when watched or just funded', boardInterval({ provider: 'wellfound', watched: true, fundedAt: new Date().toISOString() }) === WELLFOUND_EVERY && WELLFOUND_EVERY >= 6 * 36e5);
  const page = data => `<html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { apolloState: { data } } } })}</script></body></html>`;
  const html = page({
    'Startup:1': { __typename: 'Startup', id: '1', slug: 'quillfeather-labs', name: 'Quillfeather Labs', companyUrl: 'https://quillfeatherlabs.example', highConcept: 'Tools for everyday work' },
    'Startup:2': { __typename: 'Startup', id: '2', slug: 'someone-else', name: 'Someone Else' },
    'JobListing:11': { __typename: 'JobListing', id: '11', slug: 'backend-engineer', title: 'Backend Engineer', compensation: '$100k – $130k', locationNames: ['Pune'], liveStartAt: 1794009600, remote: true, startup: { __ref: 'Startup:1' } },
    'JobListing:12': { __typename: 'JobListing', id: '12', slug: 'designer', title: 'Designer', locationNames: [], liveStartAt: 1794009600, remote: false, startup: { __ref: 'Startup:2' } },
  });
  const posts = parseWellfound(html, 'Quillfeather-Labs');
  check('Wellfound: only the company’s own roles are taken, each linking back to Wellfound', posts.length === 1 && posts[0].title === 'Backend Engineer' && posts[0].url === 'https://wellfound.com/jobs/11-backend-engineer' && posts[0].company === 'Quillfeather Labs' && posts[0].location === 'Pune; Remote' && posts[0].salary === '$100k – $130k', JSON.stringify(posts[0] || {}).slice(0, 160));
  let blocked = ''; try { parseWellfound('<html><title>Just a moment...</title></html>', 'x'); } catch (e) { blocked = e.message; }
  check('Wellfound: a browser check is reported as such, never worked around', /browser check; not read/.test(blocked), blocked);
  check('Wellfound: a company link is recognised', detectInText('https://wellfound.com/company/quillfeather-labs/jobs')?.provider === 'wellfound' && detectInText('https://wellfound.com/company/quillfeather-labs')?.board === 'quillfeather-labs');
}

// 6. requests stay on the public internet (no request is sent: the name lookup and the fetch are stand-ins)
{
  const { isPrivateAddress, assertPublicUrl, guardFetch } = await import('../src/netguard.mjs');
  check('private addresses are recognised', ['127.0.0.1', '10.1.2.3', '192.168.0.1', '172.16.5.5', '169.254.169.254', '0.0.0.0', '100.64.0.1', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1'].every(isPrivateAddress));
  check('public addresses are not', ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111'].every(a => !isPrivateAddress(a)));
  const lookup = async h => [{ address: h === 'inside.example' ? '192.168.1.10' : h === 'mixed.example' ? '10.0.0.1' : '93.184.216.34' }];
  const refused = async u => { try { await assertPublicUrl(u, lookup); return false; } catch (e) { return e.blocked === true; } };
  check('this computer and the local network are refused', (await Promise.all(['http://127.0.0.1:8080/', 'http://localhost/', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data', 'http://router.local/', 'https://inside.example/x', 'http://2130706433/'].map(refused))).every(Boolean));
  check('other kinds of address are refused', await refused('file:///C:/Windows/win.ini') && await refused('ftp://files.example/') && await refused('not an address'));
  check('an ordinary site is allowed', !(await refused('https://jobs.example/roles/1')));
  const calls = [];
  const fake = async (u, o) => { calls.push(String(u)); if (String(u) === 'https://short.example/a') return new Response(null, { status: 302, headers: { location: 'http://192.168.1.1/admin' } }); if (String(u) === 'https://short.example/b') return new Response(null, { status: 301, headers: { location: 'https://jobs.example/final' } }); return new Response('ok', { status: 200 }); };
  const gf = guardFetch(fake, { lookup });
  let err = null; try { await gf('https://short.example/a'); } catch (e) { err = e; }
  check('a link that redirects into the local network is stopped before that request', err?.blocked === true && !calls.includes('http://192.168.1.1/admin'), calls.join(' → '));
  const ok = await gf('https://short.example/b'); check('an ordinary redirect is still followed', ok.status === 200 && calls.at(-1) === 'https://jobs.example/final');
  const own = await gf('http://127.0.0.1:2586/', { allowPrivate: true }); check('your own ntfy server can still be reached on purpose', own.status === 200);
}

// 7. the permanent record of what funded companies went on to post
{
  const { recordFunding, recordBoard, recordRole } = await import('../src/history.mjs');
  const h = {};
  check('a role at a company with no funding signal is not recorded', recordRole(h, 'bramblecode', { title: 'Backend Engineer', postedAt: '2026-11-01T10:00:00Z' }) === false && !h.bramblecode);
  check('a round starts the record', recordFunding(h, 'bramblecode', 'Bramblecode', { publishedAt: '2026-10-20T08:00:00Z', stage: 'Seed', amount: '$4M' }) && h.bramblecode.funding.length === 1);
  check('the same round is not recorded twice', recordFunding(h, 'bramblecode', 'Bramblecode', { publishedAt: '2026-10-20T15:00:00Z', stage: 'Seed', amount: '$4M' }) === false);
  check('the first careers board date is kept', recordBoard(h, 'bramblecode', '2026-10-25T00:00:00Z') && !recordBoard(h, 'bramblecode', '2026-11-30T00:00:00Z') && h.bramblecode.boardAt === '2026-10-25');
  check('roles are recorded once per title per day', recordRole(h, 'bramblecode', { title: 'Backend Engineer', postedAt: '2026-11-01T10:00:00Z', type: 'Full-time', level: 'Mid', specialty: 'Backend' }) && !recordRole(h, 'bramblecode', { title: 'Backend Engineer', postedAt: '2026-11-01T18:00:00Z' }) && h.bramblecode.roles.length === 1 && h.bramblecode.roles[0].at === '2026-11-01');
  check('a company named like a built-in word does not break anything', recordRole(h, 'constructor', { title: 'Engineer' }) === false && recordBoard(h, 'toString') === false && recordFunding(h, 'constructor', 'Constructor', { stage: 'Seed' }) && recordRole(h, 'constructor', { title: 'Engineer', postedAt: '2026-11-02T00:00:00Z' }));
  check('nothing personal or long is kept', JSON.stringify(Object.keys(h.bramblecode.roles[0])) === '["at","title","type","level","specialty"]');
}

// 7b. likely to hire soon: counted from the record, never assumed
{
  const { baseRates, candidates, trackPredictions, scorecard, stageOf, WINDOW, MIN_N } = await import('../src/predict.mjs');
  const now = Date.parse('2026-12-01T12:00:00Z'); const d = n => new Date(now - n * 864e5).toISOString().slice(0, 10);
  check('stages are read from the round', stageOf('Seed') === 'Seed' && stageOf('Pre-Seed') === 'Seed' && stageOf('Series A') === 'Series A' && stageOf('Series C') === 'Series B+' && stageOf('YC Winter 2026') === 'YC' && stageOf('Undisclosed') === 'Other');
  const hist = {};
  for (let i = 0; i < 24; i++) hist['old' + i] = { name: 'Old ' + i, funding: [{ at: d(100), stage: 'Seed', amount: '$2M' }], boardAt: d(120), roles: i < 18 ? [{ at: d(100 - 10 - (i % 5)), title: 'Backend Engineer', specialty: 'Backend' }] : i < 21 ? [{ at: d(100 - 80), title: 'Designer', specialty: 'Design' }] : [] };
  hist.unwatched = { name: 'Unwatched', funding: [{ at: d(100), stage: 'Seed', amount: '' }], boardAt: null, roles: [] };
  hist.tooNew = { name: 'Too New', funding: [{ at: d(10), stage: 'Seed', amount: '$5M' }], boardAt: d(30), roles: [] };
  const r = baseRates(hist, now);
  check('base rates count only companies Lookout could watch, and only rounds old enough to judge', r.Seed.n === 24 && r.Seed.hits === 18 && Math.abs(r.Seed.rate - 0.75) < 1e-9 && r.All.n === 24, JSON.stringify({ n: r.Seed.n, hits: r.Seed.hits, median: r.Seed.medianDays }));
  check('a role posted after the window does not count as a hit', r.Seed.hits === 18 && WINDOW === 45);
  check('the usual kind of first role is counted too', r.Seed.kinds[0]?.kind === 'Backend');
  hist.fresh = { name: 'Fresh Co', funding: [{ at: d(9), stage: 'Seed', amount: '$3M' }], boardAt: d(5), roles: [] };
  hist.hiring = { name: 'Already Hiring', funding: [{ at: d(9), stage: 'Seed', amount: '$3M' }], boardAt: d(5), roles: [{ at: d(2), title: 'Engineer', specialty: 'Backend' }] };
  hist.stale = { name: 'Long Ago', funding: [{ at: d(200), stage: 'Seed', amount: '' }], boardAt: d(210), roles: [] };
  const cs = candidates(hist, { fresh: { isHiring: true } }, now);
  const fresh = cs.find(c => c.key === 'fresh');
  check('a company that just raised and has not posted is flagged, with its reasons', fresh?.level === 'strong' && fresh.signals.length >= 3 && /Raised a Seed round of \$3M 9 days ago/.test(fresh.signals[0]), fresh?.signals.join(' | '));
  check('odds come from the counted base rate, with how many companies it rests on', fresh?.odds?.n === 25 && Math.abs(fresh.odds.rate - 18 / 25) < 1e-9 && fresh.odds.group === 'Seed', JSON.stringify(fresh?.odds)); // 25: the 24 above plus "Long Ago", which Lookout watched and which posted nothing
  check('a company already posting, or funded long ago, is not a prediction', !cs.some(c => c.key === 'hiring' || c.key === 'stale'));
  const few = {}; for (let i = 0; i < MIN_N - 1; i++) few['o' + i] = { name: 'O' + i, funding: [{ at: d(100), stage: 'Seed' }], boardAt: d(120), roles: [{ at: d(85), title: 'Engineer' }] };
  few.fresh = { name: 'Fresh', funding: [{ at: d(9), stage: 'Seed' }], boardAt: null, roles: [] };
  const f2 = candidates(few, {}, now).find(c => c.key === 'fresh');
  check(`with fewer than ${MIN_N} companies watched, no odds are shown at all`, f2 && f2.odds === null && f2.likely.length === 0 && f2.canSee === false);
  const log = [];
  check('flagged companies are written down once', trackPredictions(log, cs, hist, now) && log.length === cs.filter(c => c.level !== 'early').length && !trackPredictions(log, cs, hist, now));
  const p = log.find(x => x.key === 'fresh'); hist.fresh.roles.push({ at: new Date(now + 12 * 864e5).toISOString().slice(0, 10), title: 'Backend Engineer' });
  trackPredictions(log, [], hist, now + 13 * 864e5);
  check('a role in time marks the prediction right', p.outcome === 'right' && !!p.roleAt);
  const log2 = [{ key: 'tooNew', name: 'Too New', fundedAt: d(10), level: 'some', madeAt: d(0), expectBy: d(-45), outcome: null }, { key: 'unwatched', name: 'Unwatched', fundedAt: d(100), level: 'some', madeAt: d(0), expectBy: d(-45), outcome: null }];
  trackPredictions(log2, [], hist, now + 50 * 864e5);
  check('no role in time is marked wrong; a company Lookout could not watch is marked unseen, not wrong', log2[0].outcome === 'wrong' && log2[1].outcome === 'unseen');
  check('a hit rate is given only after ten are settled', scorecard(log2).rate === null && scorecard([...Array(8).fill({ outcome: 'right' }), ...Array(2).fill({ outcome: 'wrong' }), { outcome: 'unseen' }, { outcome: null }]).rate === 0.8);
}

// 7c. investors' portfolio pages (made-up pages; no request is sent)
{
  const { PARSE, INVESTORS, EXPERIMENTAL_INVESTORS, investorAllowed, readInvestor, newCompanies } = await import('../src/investors.mjs');
  check('every investor has a reader', INVESTORS.every(v => typeof PARSE[v.id] === 'function') && INVESTORS.length === 13);
  check('the three sites whose terms forbid it are off unless switched on, each by its own switch', EXPERIMENTAL_INVESTORS.join() === 'bessemer,crv,peakxv' && INVESTORS.filter(v => v.experimental).every(v => !investorAllowed(v, {}) && !investorAllowed(v, { ycSite: true, wellfound: true }) && investorAllowed(v, { [v.id]: true })) && !investorAllowed(INVESTORS.find(v => v.id === 'crv'), { bessemer: true }));
  check('the other ten are read without a switch', INVESTORS.filter(v => !v.experimental).length === 10 && INVESTORS.filter(v => !v.experimental).every(v => investorAllowed(v, {})));
  const a16z = PARSE.a16z('<script>window.a16z_portfolio_companies = [{"id":"1","title":"Quillfeather &amp; Co","socials":[{"x":{"y":"]"}}],"web":"https:\\/\\/quillfeather.example\\/about"},{"id":"2","title":"Bramblecode","web":""}];</script>');
  check('a list embedded in a page is read: name and website only', a16z.length === 2 && a16z[0].name === 'Quillfeather & Co' && a16z[0].website === 'https://quillfeather.example' && a16z[1].website === '' && Object.keys(a16z[0]).sort().join() === 'name,slug,website');
  const sm = PARSE.sequoia('<urlset><url><loc>https://sequoiacap.com/our-team</loc></url><url><loc>https://sequoiacap.com/companies/tidewater-robotics</loc></url><url><loc>https://sequoiacap.com/companies/kestrel</loc></url></urlset>');
  check('a list of company pages is read, other pages ignored', sm.length === 2 && sm[0].slug === 'tidewater-robotics' && sm[0].name === 'Tidewater Robotics' && sm[0].nameFromSlug === true);
  const ff = PARSE.foundersfund(JSON.stringify([{ id: 1, slug: 'orbitfold', title: { rendered: 'Orbitfold' }, profiles: '<p><a href="https://orbitfold.example/">Website</a></p>' }]));
  check('a published feed is read', ff[0].name === 'Orbitfold' && ff[0].website === 'https://orbitfold.example');
  let short = ''; try { await readInvestor({ id: 'sequoia', name: 'Sequoia Capital', url: 'https://x.example' }, async () => ({ body: '<html><title>Just a moment...</title></html>' })); } catch (e) { short = e.message; }
  check('a page with no list (a bot check, a new layout) is an error, never "everything is new"', /did not hold a company list/.test(short), short);
  const st = {}; const L = n => Array.from({ length: n }, (_, i) => ({ slug: 'c' + i, name: 'C' + i }));
  check('the first read records the list and counts nothing as new', newCompanies(st, L(50)).length === 0 && st.seen.length === 50);
  const add = newCompanies(st, [...L(50), { slug: 'fennel', name: 'Fennel Harbor' }]);
  check('a company added later is new, once', add.length === 1 && add[0].name === 'Fennel Harbor' && newCompanies(st, [...L(50), { slug: 'fennel', name: 'Fennel Harbor' }]).length === 0);
  let broke = ''; try { newCompanies(st, L(10)); } catch (e) { broke = e.message; }
  check('a list that lost most of its companies is distrusted and changes nothing', /too much to trust/.test(broke) && st.seen.length === 51);
  check('dozens appearing at once is treated as a redesign, not as news', newCompanies(st, [...L(50), { slug: 'fennel', name: 'F' }, ...Array.from({ length: 60 }, (_, i) => ({ slug: 'n' + i, name: 'N' + i }))]).length === 0);
  const { candidates } = await import('../src/predict.mjs'); const now = Date.now(); const day = new Date(now - 3 * 864e5).toISOString().slice(0, 10);
  const c = candidates({ fennel: { name: 'Fennel Harbor', funding: [{ at: day, stage: 'Backed by South Park Commons', amount: '' }], boardAt: null, roles: [] } }, {}, now)[0];
  check('a newly backed company is flagged, saying where the signal came from', /^Added to South Park Commons’s portfolio page 3 days ago$/.test(c?.signals[0] || ''), c?.signals[0]);
}

// 7d. skill gaps counted across roles (no AI, no advice)
{
  const { growPlan, MIN_PIPELINE } = await import('../public/grow.mjs');
  const role = (id, company, skills) => ({ id, company, title: 'Engineer', skills });
  const me = { skills: ['Python', 'SQL', 'Docker'] };
  const jobs = [
    ...Array.from({ length: 6 }, (_, i) => role('k' + i, 'Co' + i, ['Python', 'SQL', 'Kubernetes'])),      // Kubernetes is the only gap in six
    ...Array.from({ length: 3 }, (_, i) => role('g' + i, 'Go' + i, ['Python', 'Docker', 'Go', 'AWS'])),     // two gaps each
    role('x1', 'Far', ['Rust', 'Haskell', 'Erlang', 'OCaml']),                                               // nothing in common: out of reach
    { ...role('c1', 'Closed', ['Python', 'SQL', 'Terraform']), closedAt: '2026-11-01T00:00:00Z' },
  ];
  // within reach: roles that fit or are a close call by the rules (R-4.6-13), handed in by the window; x1 stands for one set aside
  const reach = j => j.id !== 'x1';
  const g = growPlan(jobs, me, {}, reach);
  check('roles within reach (a fit or a close call) are counted; set-aside and closed ones are not', g.basis === 'reach' && g.total === 9, `${g.total} roles`);
  check('the skill that is the only gap most often comes first, with the numbers behind it', g.learn[0]?.name === 'Kubernetes' && g.learn[0].roles === 6 && g.learn[0].onlyGap === 6 && Math.abs(g.learn[0].share - 6 / 9) < 1e-9 && g.learn[0].companies.length === 3, JSON.stringify(g.learn[0]));
  check('other gaps follow', g.learn.map(x => x.name).slice(1).sort().join() === 'AWS,Go' && g.learn[1].nearGap === 3 && g.learn[1].onlyGap === 0);
  check('without a scan, nothing is said about what your work shows', g.informed === false && g.brush.length === 0);
  // the real path: a résumé lists three skills, a scan of GitHub finds code in only one of them
  const { weighSkills } = await import('../src/evidence.mjs');
  const scanned = { ...me, resumeSkills: me.skills, scan: { at: new Date().toISOString(), github: { repos: [{ name: 'demo-api', pushedAt: new Date().toISOString(), sizeKB: 300, evidence: [{ skill: 'Python', kind: 'language', weight: 0.6, detail: 'main 80%' }] }] } } };
  const w = weighSkills(scanned);
  check('after a scan, each listed skill has a measure of how much your work shows it', w.skillShown.python >= 0.15 && w.skillShown.sql === 0 && w.skillShown.docker === 0 && w.strength.sql >= 0.45, JSON.stringify(w.skillShown));
  check('before a scan there is no such measure', Object.keys(weighSkills({ ...me, resumeSkills: me.skills }).skillShown).length === 0);
  const g2 = growPlan(jobs, { ...scanned, ...w }, {}, reach);
  check('a listed skill the scanned work does not show is reported, with where it is listed', g2.informed && g2.brush.map(x => x.name).join() === 'SQL,Docker' && g2.brush[0].roles === 6 && /résumé/.test(g2.brush[0].why) && !g2.brush.some(x => x.name === 'Python'), JSON.stringify(g2.brush));
  const pipe = Object.fromEntries(Array.from({ length: MIN_PIPELINE }, (_, i) => ['p' + i, { status: 'saved' }]));
  const g3 = growPlan([...jobs, ...Array.from({ length: MIN_PIPELINE }, (_, i) => role('p' + i, 'Pipe' + i, ['Python', 'Terraform']))], me, pipe);
  check('with enough roles in the pipeline, only those are counted', g3.basis === 'pipeline' && g3.total === MIN_PIPELINE && g3.learn[0].name === 'Terraform');
  check('no profile skills: nothing is claimed', growPlan(jobs, { skills: [] }, {}).total === 0);
  // the same counts as a prompt for the person's own AI
  const { skillsPrompt } = await import('../public/grow.mjs');
  const who = { ...scanned, ...w, name: 'Sam Example', email: 'sam@example.com', phone: '555 0100', headline: 'Backend engineer', github: 'https://github.com/sam-example' };
  const sp = skillsPrompt(g2, who);
  check('the skills prompt carries the same counts as the screen', /Kubernetes: named by 6 of 9 \(67%\)\. In 6 of them it is the only named skill I do not list\./.test(sp) && /9 open roles/.test(sp) && /- SQL: named by 6 of 9\./.test(sp), sp.slice(0, 200));
  check('...says what a count does not mean, and that unread work was not read', /not how much it matters to an employer/.test(sp) && /Do not invent/.test(sp) && /private or elsewhere was not read/.test(sp));
  check('...and leaves out name, email address, phone number and links', !/Sam Example|sam@example|555 0100|github\.com/.test(sp) && /Headline: Backend engineer/.test(sp) && /Skills I list: Python, SQL, Docker/.test(sp));
  check('with enough pipeline roles the prompt says the counts are from the pipeline', /open roles in my pipeline/.test(skillsPrompt(g3, me)) && !/PUBLIC CODE/.test(skillsPrompt(g3, me)));
  check('nothing to count: no prompt', skillsPrompt(growPlan(jobs, { skills: [] }, {}), {}) === '' && skillsPrompt(null, me) === '');
}

// 7e. the skills sentence counts every skill a posting names, technical and general alike, and there is no number (D1)
{
  const { fit } = await import('../public/filters.mjs');
  const O = await import('../public/outcome.mjs');
  const sk = (...names) => names.map(name => ({ name }));
  // a reported case: four technical skills on the profile (three backed by scanned work), and the posting also
  // names Operations and Partnerships, which the profile does not list
  const me = { skills: ['Python', 'JavaScript', 'TypeScript', 'Java'], strength: { python: 0.9, javascript: 0.8, typescript: 0.8, java: 0.5 } };
  const at = new Date().toISOString();
  const ops = { id: 'ops1', postedAt: at, title: 'Operations Associate', specialty: 'Operations', skills: sk('Python', 'JavaScript', 'TypeScript', 'Java', 'Operations', 'Partnerships') };
  const f = fit(ops, me);
  check('match: a posting naming 4 technical and 2 general skills, with the 4 technical ones on the profile, reads 4 of 6', f.have.length === 4 && f.have.length + f.missing.length === 6 && f.missing.join() === 'Operations,Partnerships' && f.strong.length === 3, JSON.stringify(f));
  check('match: there is no 0 to 100 number any more (D1); the learned tie-break gets h over the larger of n and 3', !('pct' in f) && Math.abs(f.ratio - 4 / 6) < 1e-9 && fit({ id: 'two', skills: sk('Python', 'Go') }, me).ratio === 1 / 3, JSON.stringify(f));
  const P = O.personOf(me, null, Date.parse('2026-12-11T12:00:00Z'));
  const s = O.skillsOf(ops, { rd: 1 }, P);
  check('skills sentence (R-4.6-01): "You have 4 of the 6 skills it names. Not on your profile: Operations, Partnerships."', s.state === 'known' && s.line === 'You have 4 of the 6 skills it names. Not on your profile: Operations, Partnerships.', s.line);
  const withOps = { ...me, skills: [...me.skills, 'Operations'] };
  const g = fit({ ...ops, id: 'ops2' }, withOps);
  check('match: a general skill on the profile counts as had (5 of 6); one not on it stays missing', g.have.includes('Operations') && g.missing.join() === 'Partnerships', JSON.stringify([g.have, g.missing]));
  check('match: technical skills are listed before general ones, had and missing alike', f.have.every(n => !['Operations', 'Partnerships'].includes(n)) && g.have.at(-1) === 'Operations');
  const general = { id: 'g1', skills: sk('Sales', 'Operations') };
  check('match: a posting naming only general skills is counted the same way (none on the profile, not left out)', fit(general, me).have.length === 0 && fit(general, me).missing.length === 2);
  // D2: nice-to-have skills are counted and marked
  const sn = O.skillsOf(ops, { rd: 1, nice: ['Partnerships'] }, P);
  check('skills sentence (D2): a nice-to-have skill counts in n and is marked "(nice to have)"', sn.n === 6 && sn.line === 'You have 4 of the 6 skills it names. Not on your profile: Operations, Partnerships (nice to have).', sn.line);
  // R-4.6-02 and R-4.6-03
  const few = O.skillsOf({ id: 'f1', skills: sk('Java', 'Kotlin') }, { rd: 1 }, P);
  check('names few skills (R-4.6-02): under three named reads "Names few skills: 1 of 2" and no number', few.state === 'few' && few.line === 'Names few skills: 1 of 2. Not on your profile: Kotlin.', few.line);
  const three = O.skillsOf({ id: 'f2', skills: sk('Java', 'Kotlin', 'Go') }, { rd: 1 }, P);
  check('...and three named is a full sentence', three.state === 'known' && /^You have 1 of the 3 skills it names\./.test(three.line), three.line);
  const stub = O.skillsOf({ id: 'f3', skills: sk('Java', 'Kotlin', 'Go') }, {}, P);
  check('skills not known (R-4.6-03): under 300 characters of the posting\'s text, no count at all', stub.state === 'unknown' && stub.line === 'Skills not known: the posting’s text was not available.', stub.line);
  const none = O.skillsOf({ id: 'f4', skills: sk('Java') }, { rd: 1 }, O.personOf({ skills: [] }));
  check('with no skills on the profile, the role says to add them (R-4.6-08)', none.state === 'noskills' && /Add your skills/.test(none.line));
}

// 7f. What a role is (RULES.md 4.2): one decision gives the kind and computing yes / no / unsure, from the title first;
// the posting, the skills and the company's other roles may only move a role to computing or leave it unsure.
{
  const K = await import('../src/kind.mjs');
  const { classifyRole, isComputingRole, titleRulesOut, FIELDS, deepAttributes } = await import('../src/taxonomy.mjs');
  const { FIELDS: CLIENT_FIELDS } = await import('../public/filters.mjs');
  const cl = (title, o = {}) => K.classify({ title, ...o });
  const sure = (n, where = 'required') => n.map(name => ({ name, where, sure: true }));
  const expect = (label, cases) => { const bad = cases.filter(([t, cs, kind, o]) => { const r = cl(t, o); return r.cs !== cs || (kind && r.kind !== kind); }).map(([t, cs, kind, o]) => { const r = cl(t, o); return `${t}: ${r.kind} ${r.cs} (want ${kind || ''} ${cs})`; }); check(label, !bad.length, bad.join(' ; ')); };
  expect('a director, head or VP of artificial intelligence is AI / ML work, and a business word still wins', [['Director of Artificial Intelligence', true, 'AI / ML'], ['Head of Generative AI', true, 'AI / ML'], ['VP of ML', true, 'AI / ML'], ['Director of AI Sales', false, 'Sales']]);
  // R-4.2-01 the list of kinds: one list, every kind computing or not
  check('kinds (R-4.2-01): one list in the server and the app, the field is called "Computing" (D5)', FIELDS === CLIENT_FIELDS && FIELDS.Computing.includes('Tech Consulting') && !('Software & IT' in FIELDS));
  check('kinds (R-4.2-01): Chip Design, Robotics & Autonomy, Solutions & Pre-sales and Technical Program / Product are computing kinds; Robotics left Core Engineering', ['Chip Design', 'Robotics & Autonomy', 'Solutions & Pre-sales', 'Technical Program / Product'].every(k => FIELDS.Computing.includes(k)) && !FIELDS['Core Engineering'].includes('Robotics'));
  // R-4.2-02 cleaning the title
  check('title (R-4.2-02): accents, gender tags and job nouns in other languages are read the same', K.cleanTitle('Développeur Logiciel (H/F)') === 'software developer' && K.cleanTitle('Ingeniero de Datos (m/w/d)') === 'data engineer' && K.cleanTitle('Sr. Data Eng') === 'senior data engineer', `${K.cleanTitle('Développeur Logiciel (H/F)')} | ${K.cleanTitle('Ingeniero de Datos (m/w/d)')} | ${K.cleanTitle('Sr. Data Eng')}`);
  check('title (R-4.2-02): "GE Vernova - Project Engineer Intern" reads its job from the part with a job noun', cl('GE Vernova - Project Engineer Intern').step !== 'profession');
  // R-4.2-03 Rule A, both directions
  expect('another profession (R-4.2-03): recruiting, finance, health, catering and selling titles are not computing, whatever tools they name', [
    ['Technical Recruiter, Software', false, 'HR / Recruiting'], ['Senior FP&A Analyst', false, 'Finance', { skills: sure(['Python', 'SQL', 'Power BI']) }], ['Medical Coder', false],
    ['Mobile Catering Assistant', false], ['E-Commerce Business Developer', false, 'Sales'], ['Treasury Analyst', false, 'Finance', { skills: sure(['Python', 'SQL', 'Power BI']) }],
    ['Fraud Investigation Specialist', false, 'Finance', { skills: sure(['C++', 'C#', 'PHP', 'Azure']) }], ['Outbound Sales Development Representative (US Automotive Software)', false], ['Business Developer B2B (H/F)', false]]);
  expect('another profession (R-4.2-03): a computing job noun after or containing the profession word wins', [
    ['Software Engineer, Payments Sales', true], ['Sales Software Engineer', true], ['Data Analyst, Supply Chain & Logistics', true, 'Data Analytics'], ['Engineering Manager - Payroll', true]]);
  expect('product and programme managers (D6): plain Product Manager is not computing; one with a technical word is Technical Program / Product', [
    ['Product Manager', false, 'Product'], ['Technical Product Manager', true, 'Technical Program / Product'], ['Senior Program Manager - Audit Ops', false], ['Product Manager, Data Platform', true, 'Technical Program / Product']]);
  expect('paid AI work (D9): coding gigs are computing, other AI-training gigs are not', [
    ['Coding Expert, AI Trainer', true, 'Software Engineering'], ['AI Data Rater', false, 'Other'], ['AI Language Specialist | Danish L2 Expertise', false], ['Danish Speakers Needed to Help Train AI Agents on Tasks', false]]);
  // R-4.2-04 Rule B
  expect('a computing job noun (R-4.2-04): the title names computing work, with the most specific kind', [
    ['Staff Software Engineer, AI Platform', true, 'AI / ML'], ['Data Center Technician', true, 'IT & Support'], ['ASIC Design Verification Engineer', true, 'Chip Design'], ['Robotics Software Engineer', true, 'Robotics & Autonomy'],
    ['Quant Developer', true, 'Quant'], ['Salesforce Technical Architect', true], ['Information Systems Security Officer', true], ['Senior Systems Administrator', true, 'IT & Support'], ['Senior Back-End Java Engineer (CX domain)', true]]);
  expect('a computing job noun (R-4.2-04): "quantum" is not Quant; robotics technicians are not computing; a front end of a wafer fab is not Frontend', [
    ['Robotics Service Technician', false, 'Manufacturing'], ['Front End Wafer Fabrication Manager', false, 'Manufacturing']]);
  check('a computing job noun (R-4.2-04): IonQ "Staff Quantum Solution Engineer, Chemistry" is not labelled Quant', cl('Staff Quantum Solution Engineer, Chemistry').kind !== 'Quant');
  // R-4.2-05 Rule C, D7
  expect('a physical domain (R-4.2-05): civil, thermal, aerospace and electrical titles are not computing, even with Python and C++ on the posting', [
    ['Principal Engineer - Civil & Structural Substation', false, 'Civil / Construction', { description: 'We build software in Python on Kubernetes. '.repeat(10) }], ['Staff Thermal Engineer', false, 'Mechanical', { skills: sure(['Python', 'MATLAB']) }],
    ['Sr. GNC Engineer (Starship)', false, 'Aerospace'], ['Propulsion Engineer', false], ['RF Engineer', false, null, { skills: sure(['Python', 'C++', 'Linux', 'Git']) }], ['Opto-mechanical Engineer (Quantum Computing)', false], ['AI Server Mechanical Principal Engineer', false]]);
  expect('GNC, controls and simulation engineers (D7): not computing unless the title says software', [
    ['GNC Engineer', false], ['Controls Engineer', false], ['Simulation Engineer', false], ['Simulation Software Engineer', true], ['Flight Software Engineer', true], ['Electronic Systems Engineer - Software', true, 'Software Engineering']]);
  // R-4.2-06 Rule D
  expect('"Non-Tech" in the title is not computing (R-4.2-06), unless it speaks of the people wanted', [['Co-op/Apprentice (Non-Tech)', false], ['Project Management Intern - Commercial (Non-technical)', false], ['Technology Intern, Non-Tech Backgrounds Welcome', true], ['Software Engineer', true]]);
  expect('bare words with the right job noun (R-4.2-06)', [['Cloud Landing Zone Engineer', true, 'DevOps / Cloud'], ['Senior Manager, Performance Analytics', true, 'Data Analytics'], ['Technology Intern', true]]);
  check('bare words (R-4.2-06): "Reliability Engineering Intern" is not decided by the title', cl('Reliability Engineering Intern').cs !== false && cl('Reliability Engineering Intern').step !== 'title-word', JSON.stringify(cl('Reliability Engineering Intern')));
  // R-4.2-07 Rule E
  expect('business words with a desk or manager noun (R-4.2-07): not computing', [['Senior AI adoption lead', false, 'Operations'], ['Platform Partnerships Lead, AI Labs', false], ['Director, AI Strategy & Enablement', false]]);
  check('business words (R-4.2-07): 3 or more strong skills from the requirement lines keep the role in (never out)', cl('Program Manager, Platform Delivery', { skills: sure(['Python', 'Kubernetes', 'Terraform']) }).cs !== false || cl('Program Manager, Platform Delivery').cs === true);
  check('business words (R-4.2-07): GRC and security delivery are Security first', cl('Security GRC Manager').cs === true && cl('Security Delivery Lead').cs === true, `${cl('Security GRC Manager').kind} ${cl('Security Delivery Lead').kind}`);
  // R-4.2-08 Rule F
  expect('pre-sales (R-4.2-08): software words make it computing, physical products make it sales, nothing either way is unsure', [
    ['Heat Pump Sales Engineer', false, 'Sales'], ['Solutions Engineer, Cloud Security', true, 'Solutions & Pre-sales'], ['Forward Deployed Engineer', true, 'Solutions & Pre-sales'], ['Senior Sales Engineer - Eastern Canada', null, 'Solutions & Pre-sales'], ['Sales Engineer', null]]);
  check('pre-sales (R-4.2-08): the unsure reason names pre-sales', /a pre-sales role, and nothing shows whether the product is software/.test(cl('Sales Engineer').why));
  // R-4.2-09 Rule G: only toward computing
  const swText = 'Department: Software\n' + 'You will write code in Python and Go, run services on Kubernetes and AWS, and review pull requests. '.repeat(4);
  const madeText = 'You will build vehicle structures on the production floor: welding, fabrication and assembly with our technicians, machining and tooling. '.repeat(4);
  check('the posting (R-4.2-09): a department line or the word balance moves a dual title to computing', cl('Staff Engineer', { description: swText }).cs === true && cl('Staff Engineer', { description: swText }).why === 'The posting is about software work.');
  check('the posting (R-4.2-09, rule H): a posting about welding never sets the role aside, it stays unsure', cl('Build Engineer (Starship)', { description: madeText }).cs === null && cl('Staff Engineer', { description: 'Department: Manufacturing\n' + madeText }).cs === null);
  // R-4.2-10 Rule H
  check('skills (R-4.2-10): 2 strong skills from the requirement lines make an engineering-noun role computing', cl('Systems Engineer', { skills: sure(['Python', 'Kubernetes']) }).cs === true);
  check('skills (R-4.2-10): skills from the role lines, unsure skills and weak skills (SQL, Excel) never decide', cl('Systems Engineer', { skills: sure(['Python', 'Kubernetes'], 'role') }).cs === null && cl('Systems Engineer', { skills: [{ name: 'Python', where: 'required', sure: false }, { name: 'Go', where: 'required', sure: false }] }).cs === null && cl('Systems Engineer', { skills: sure(['SQL', 'Excel', 'Tableau']) }).cs === null);
  check('skills (R-4.2-10): design skills never set a role aside', cl('Systems Engineer', { skills: sure(['SolidWorks', 'CAD', 'MATLAB']) }).cs === null);
  K.setCompanyLean([...Array.from({ length: 6 }, (_, i) => ({ company: 'Softco', title: `Backend Engineer ${i}` })), ...Array.from({ length: 6 }, (_, i) => ({ company: 'Mechco', title: `Mechanical Engineer ${i}` }))]);
  check('company (R-4.2-10): an engineering role at a company whose other roles are software roles is computing', cl('Staff Engineer', { company: 'Softco' }).cs === true && cl('Staff Engineer', { company: 'Softco' }).step === 'company');
  check('company (R-4.2-10, rule H): a company whose other roles are not software never sets a role aside', cl('Staff Engineer', { company: 'Mechco' }).cs === null);
  K.setCompanyLean([]);
  // R-4.2-11 unsure and the reason line
  const un = cl('Business Analyst');
  check('unsure (R-4.2-11, D8): a plain Business Analyst is unsure, guessed Data Analytics, with its reason', un.cs === null && un.kind === 'Data Analytics' && /^Not sure this is computing work/.test(un.why), JSON.stringify(un));
  check('unsure (D8): an IT, SAP or CRM business analyst is computing', cl('IT Business Analyst').cs === true && cl('SAP Business Analyst').cs === true && cl('CRM Business Analyst').cs === true);
  check('reason lines (R-4.2-11): every answer says why', cl('Software Engineer').why === 'The title names computing work.' && cl('Technical Recruiter').why === 'The job is recruiting work.' && cl('Civil Engineer').why === 'The title names civil or construction work.');
  check('deepAttributes: cs is true, false or null, and the reason is kept as csWhy', deepAttributes({ title: 'Business Analyst', description: '' }).cs === null && deepAttributes({ title: 'Business Analyst', description: '' }).csWhy === un.why);
  check('compatibility: classifyRole and isComputingRole give the kind and the three-way answer', classifyRole('Senior Backend Engineer') === 'Backend' && isComputingRole({ title: 'Nurse' }) === false && isComputingRole({ title: 'Sales Engineer' }) === null);
  // R-4.2-12 the door
  check('the door (R-4.2-12): only another profession or a physical domain skips a title; pre-sales, consultants and business words never', titleRulesOut('Opto-mechanical Engineer (Quantum Computing)') && titleRulesOut('Outbound Sales Development Representative (US Automotive Software)') && !titleRulesOut('Software Engineer (Thermal & Fluid Analysis)') && !titleRulesOut('Principal Engineer') && !titleRulesOut('Sales Engineer') && !titleRulesOut('Management Consultant') && !titleRulesOut('Senior AI adoption lead'));
  // Tech consulting, kept from the interim work
  const tc = ['Technology Consultant', 'Tech Consulting Intern', 'SAP Consultant', 'Database Consultant', 'Associate Technology Consultant', 'IT Advisory', 'Senior Database Consultant - PostgreSQL, Professional Services', 'Cybersecurity Consultant', 'Salesforce Consultant', 'Oracle Cloud PPM Consultant'];
  const wrong = tc.filter(t => cl(t).kind !== 'Tech Consulting' || cl(t).cs !== true);
  check('tech consulting: technology, SAP, database, cybersecurity and IT advisory consultants are Tech Consulting and computing', !wrong.length, wrong.map(t => `${t}: ${cl(t).kind}`).join(' ; '));
  const notTc = ['Management Consultant', 'Strategy Consultant', 'IT Sales Consultant', 'IT Recruitment Consultant', 'Consultor de Vendas - Sapé/PB', 'Financial Advisor'];
  const tcWrong = notTc.filter(t => cl(t).kind === 'Tech Consulting' || cl(t).cs === true);
  check('tech consulting: management, strategy, sales and recruitment consultants are neither Tech Consulting nor computing', !tcWrong.length, tcWrong.map(t => `${t}: ${cl(t).kind} ${cl(t).cs}`).join(' ; '));
  // R-4.2-13 the vocabulary update
  check('vocabulary (R-4.2-13): the shipped patterns "evals?", "qubits?" and "context engineer\\w*" now match', !!K.vocabPattern('evals?')?.test('llm evals engineer') && !!K.vocabPattern('qubits?')?.test('qubit engineer') && !!K.vocabPattern('context engineer\\w*')?.test('senior context engineering lead'));
  check('vocabulary (R-4.2-13): plain phrases allow a final s, words under 3 letters are refused unless allowed', !!K.vocabPattern('digital twin')?.test('digital twins') && K.vocabPattern('qx') === null && !!K.vocabPattern('xr'));
  const v1 = K.setVocab({ computing: ['spatial computing', 'reef'], notComputing: ['reef', { word: 'dog walker', kind: 'Operations' }], physical: [{ word: 'kiln', kind: 'Manufacturing' }] });
  check('vocabulary (R-4.2-13): a word in two lists is used in neither, and the log can say which', v1.dropped.includes('reef'));
  check('vocabulary (R-4.2-13): it can add computing words, other professions and physical trades', cl('Spatial Computing Engineer').cs === true && cl('Dog Walker').cs === false && cl('Kiln Engineer').cs === false && cl('Reef Engineer').cs !== true, `${cl('Spatial Computing Engineer').cs} ${cl('Dog Walker').cs} ${cl('Kiln Engineer').cs}`);
  K.setVocab({});
}

// 7g. The scope after the rules change: stored roles are labelled again on load, the ones no longer computing leave
// (roles in a pipeline stay), set-aside links whose titles now pass come back, and the log says how many (R-4.2-12)
{
  const { OffScope } = await import('../src/store.mjs');
  const os = await import('node:os'); const path = await import('node:path');
  const dir = path.join(os.tmpdir(), `lookout-test-csrules-${process.pid}`); fs.rmSync(dir, { recursive: true, force: true });
  const a = new Store(dir); await a.load(); a.state.settings.scope = 'computing';
  const now = new Date().toISOString();
  const old = (id, title) => ({ id, title, company: 'Made-up Co', url: `https://jobs.example/made-up/${id}`, urls: [`https://jobs.example/made-up/${id}`], location: 'Remote', type: 'Full-time', level: 'Mid', specialty: 'Software Engineering', field: 'Software & IT', cs: true, skills: [], description: '', postedAt: now, precision: 'minute', firstSeen: now, lastSeen: now, sources: [{ source: 'ats', url: `https://jobs.example/made-up/${id}`, postedAt: now, seenAt: now }] });
  a.state.jobs.push(old('m1', 'Staff Mechanical Product Engineer (Platform)'), old('m2', 'AI Server Mechanical Principal Engineer'), old('m3', 'SAP Consultant'), old('m4', 'Backend Engineer'), old('m5', 'Sales Engineer'));
  a.state.tracking.m2 = { status: 'saved', at: now }; a.state.csRules = 2; delete a.state.labelRules;
  // a link set aside under the old rules, with its title: a pre-sales title the old filter ruled out, and one that stays out
  a.offScope.add('https://jobs.example/made-up/back', 'Solutions Engineer, Data Platform', 'Made-up Co'); a.offScope.add('https://jobs.example/made-up/out', 'Staff Nurse', 'Made-up Co'); a.offScope.add('https://jobs.example/made-up/plain');
  a.touch(); await a.save(); a.db?.close();
  const logs = []; const log0 = console.log; console.log = (...x) => logs.push(x.join(' '));
  let b; try { b = new Store(dir); await b.load(); } finally { console.log = log0; }
  const ids = b.state.jobs.map(j => j.id);
  check('scope (R-4.2-12): after a restart, a stored role that no longer counts leaves the lists and one in the pipeline stays', !ids.includes('m1') && ids.includes('m2') && b.byId.get('m2').cs === false, ids.join());
  check('scope: ...a technology consultant stays as Tech Consulting, a backend engineer stays, an unsure pre-sales role stays (cs null)', b.byId.get('m3')?.specialty === 'Tech Consulting' && ids.includes('m4') && b.byId.get('m5')?.cs === null, `${b.byId.get('m3')?.specialty} ${b.byId.get('m5')?.cs}`);
  check('scope: ...a stored role is labelled again with the renamed field', b.byId.get('m4')?.field === 'Computing');
  const inOff = end => [...b.offScope].some(u => u.endsWith(end));
  check('scope (R-4.2-12): offScope keeps the title, and a set-aside link whose title now passes comes back', !inOff('/back') && inOff('/out') && inOff('/plain') && inOff('/m1') && [...b.offScope.entries()].find(([u]) => u.endsWith('/m1'))?.[1]?.t === 'Staff Mechanical Product Engineer (Platform)', JSON.stringify([...b.offScope.entries()]));
  check('scope: ...and the log says how many changed, how many left and how many came back', logs.some(l => /roles labelled again \(rules version \d+\): \d+ changed kind or computing answer; 1 no longer computing work left the lists \(1 in a pipeline stay\); 1 set-aside link comes back/.test(l)), logs.join(' | '));
  b.touch(); await b.save(); b.db?.close();
  const logs2 = []; console.log = (...x) => logs2.push(x.join(' '));
  let c; try { c = new Store(dir); await c.load(); } finally { console.log = log0; }
  check('scope: it happens once, not on every restart, and the titles survive the restart', !logs2.some(l => /roles labelled again \(/.test(l)) && [...c.offScope.entries()].find(([u]) => u.endsWith('/m1'))?.[1]?.t === 'Staff Mechanical Product Engineer (Platform)', logs2.join(' | '));
  // a vocabulary change re-runs it too
  c.vocabKey = 'another'; const r = c.relabel({ why: 'vocab', log: () => { } });
  check('scope (R-4.2-12): a vocabulary update re-runs the scope', c.state.labelRules.endsWith('|another') && typeof r.left === 'number');
  c.db?.close(); fs.rmSync(dir, { recursive: true, force: true });
  const o = new OffScope(['https://a.example/1', 'https://a.example/2\u0001Nurse\u0001Clinic']);
  check('offScope: old rows with no title are read, new rows keep title and company', o.has('https://a.example/1') && o.m.get('https://a.example/2').t === 'Nurse' && [...o.rows()].includes('https://a.example/2\u0001Nurse\u0001Clinic') && [...o.rows()].includes('https://a.example/1'));
}

// 7h. The renamed field (D5): saved views, fit profiles and their builds are migrated together; old values still read
{
  const os = await import('node:os'); const path = await import('node:path');
  const { normalizeFilters, renameFilters } = await import('../public/filters.mjs');
  const { tidyField } = await import('../src/fit.mjs');
  check('renamed field (D5): an old saved view reads as "Computing" and "Robotics & Autonomy"', normalizeFilters({ fields: ['Software & IT'], specialties: ['Robotics'], excludeFields: ['Core Engineering'] }).fields.join() === 'Computing' && normalizeFilters({ specialties: ['Robotics'] }).specialties.join() === 'Robotics & Autonomy');
  check('renamed field (D5): the fit profile accepts the old names and stores the new ones', tidyField('fields', ['Software & IT']).value?.join() === 'Computing' && tidyField('roleKinds', ['Robotics', 'Backend']).value?.join() === 'Robotics & Autonomy,Backend');
  check('visa split (R-4.1-12): a view that named "Citizens / clearance only" names the three new values', renameFilters({ notVisa: ['Citizens / clearance only'] }).notVisa.join() === 'Citizens only,US persons only,Security clearance');
  const dir = path.join(os.tmpdir(), `lookout-test-rename-${process.pid}`); fs.rmSync(dir, { recursive: true, force: true });
  // a data folder shaped like the old one: views and a fit profile with the old names
  const a = new Store(dir); await a.load();
  a.state.filterSets = [{ id: 'v1', name: 'Mine', alert: true, filters: { fields: ['Software & IT'], specialties: ['Robotics'], visa: ['Citizens / clearance only'] } }];
  a.state.profiles = [{ id: 'p1', label: 'Me', fit: { fields: ['Software & IT'], roleKinds: ['Robotics', 'Backend'], avoidKinds: [], auto: { fields: ['Software & IT'], roleKinds: ['Robotics'] }, source: {} } }, { id: 'p2', label: 'Other', filterSets: [{ id: 'v2', name: 'Theirs', filters: { excludeFields: ['Software & IT'] } }] }];
  delete a.state.kindsRenamed; a.touch(); await a.save(); a.db?.close();
  const logs = []; const log0 = console.log; console.log = (...x) => logs.push(x.join(' '));
  let b; try { b = new Store(dir); await b.load(); } finally { console.log = log0; }
  const v = b.state.filterSets[0].filters, fp = b.state.profiles[0].fit;
  check('renamed field (D5): on first start, saved views of every profile and every fit profile are renamed, once', v.fields.join() === 'Computing' && v.specialties.join() === 'Robotics & Autonomy' && v.visa.length === 3 && fp.fields.join() === 'Computing' && fp.roleKinds.join() === 'Robotics & Autonomy,Backend' && fp.auto.fields.join() === 'Computing' && b.state.profiles[1].filterSets[0].filters.excludeFields.join() === 'Computing' && logs.some(l => /now say "Computing"/.test(l)), JSON.stringify([v, fp]));
  b.db?.close(); fs.rmSync(dir, { recursive: true, force: true });
  // the Location filter lists real countries (R-4.1-15), by every country a role's place names
  { const { placesOf } = await import('../src/posting.mjs'); const { matches, normalizeFilters, placeNames, placeOptions } = await import('../public/filters.mjs'); const { inferCountry } = await import('../src/enrich.mjs'); const { COUNTRY_NAMES } = await import('../src/countries.mjs');
    const at = l => [...new Set(placesOf({ location: l }).map(p => p.c).filter(Boolean))].sort().join('+') || '-'; const wrong = list => list.filter(([l, c]) => at(l) !== c).map(([l, c]) => `${l}: ${at(l)}, not ${c}`);
    const G = [['Tbilisi, Georgia', 'Georgia'], ['Tbilisi, ge', 'Georgia'], ['Batumi', 'Georgia'], ['Georgia (country)', 'Georgia'], ['Remote, Georgia (country)', 'Georgia'], ['Republic of Georgia', 'Georgia'], ['Argentina; Poland; Brazil; Georgia', 'Argentina+Brazil+Georgia+Poland'], ['Armenia, Georgia, Kazakhstan', 'Armenia+Georgia+Kazakhstan'], ['United States; Armenia; Georgia; Moldova', 'Armenia+Georgia+Moldova+United States'],
      ['Georgia', 'United States'], ['Atlanta, Georgia', 'United States'], ['Remote - Georgia', 'United States'], ['Georgia; Florida', 'United States'], ['Athens, Georgia; Atlanta, Georgia', 'United States'], ['Macon, Georgia; Berlin, Germany; Paris, France', 'France+Germany+United States'], ['Georgia, United States', 'United States'], ['Utah; New York; Poland; Brazil; Georgia', 'Brazil+Poland+United States']];
    check('places: Georgia is the country only where the text makes it plain (a Georgian city, "(country)", a list of countries); everywhere else it is the US state', !wrong(G).length, wrong(G).join(' | '));
    const T = [['Vienna, VA', 'United States'], ['Vienna, Virginia, United States', 'United States'], ['Dublin, Ohio, us', 'United States'], ['Naples, FL', 'United States'], ['Alexandria, VA, United States', 'United States'], ['Lima, OH, us', 'United States'],
      ['Vienna', 'Austria'], ['Dublin, Ireland', 'Ireland'], ['Vienna, Austria', 'Austria'], ['Barcelona, CT, ES', 'Spain'], ['Medellín, CO', 'Colombia'], ['Casablanca, MA', 'Morocco'], ['Vienna, VA; Vienna, Austria', 'Austria+United States'], ['New York; Dublin; Lisbon', 'Ireland+Portugal+United States']];
    check('places: a US city that shares its name with one abroad is not read as abroad, by the state written after it; letters that are the country\'s own are the country', !wrong(T).length, wrong(T).join(' | '));
    check('places: every one of the 82 countries is read from its own name (Georgia with "(country)")', COUNTRY_NAMES.every(c => at(c === 'Georgia' ? 'Georgia (country)' : `Somewhere, ${c}`) === c), COUNTRY_NAMES.filter(c => at(c === 'Georgia' ? 'Georgia (country)' : `Somewhere, ${c}`) !== c).join());
    const role = (location, more = {}) => ({ id: location, title: 'Engineer', company: 'Quillfeather Labs', location, country: inferCountry(location), countries: at(location) === '-' ? [] : at(location).split('+'), sources: [], ...more });
    const all = [role('Warsaw, Poland'), role('Berlin, Germany; Warsaw, Poland'), role('São Paulo, Brazil'), role('Manila, Philippines'), role('Europe', { country: 'Europe (other)' }), role('Remote', { workMode: 'Remote' }), role(''), role('Kyiv, Ukraine')];
    const count = (chosen = []) => { const m = {}; for (const j of all) for (const c of placeOptions(j, chosen)) m[c] = (m[c] || 0) + 1; return m; }; const show = (f, l = all) => l.filter(j => matches(j, normalizeFilters({ placeUnknown: false, ...f }), {})).map(j => j.location).join(' | '); const c1 = count();
    check('Location filter: it offers the real countries, a role in several under each; a part of the world only for a role whose place says no more', c1.Poland === 2 && c1.Germany === 1 && c1.Brazil === 1 && c1.Philippines === 1 && c1.Ukraine === 1 && c1['Europe, country not named'] === 1 && c1.Unknown === 1 && !('Europe (other)' in c1) && !('Latin America' in c1) && !('Southeast Asia' in c1), JSON.stringify(c1));
    check('Location filter: each option gives as many roles as the number beside it', Object.entries(c1).every(([c, n]) => all.filter(j => matches(j, normalizeFilters({ countries: [c], placeUnknown: false }), {})).length === n));
    const stored = ['Europe (other)', 'Latin America', 'Southeast Asia'].map(r => [r, show({ countries: [r] }) === all.filter(j => j.country === r).map(j => j.location).join(' | ') && count([r])[r] === all.filter(j => j.country === r).length, show({ notCountries: [r], placeUnknown: true }) === all.filter(j => j.country !== r).map(j => j.location).join(' | ')]);
    check('Location filter: a saved filter that names a part of the world as before ("Europe (other)", "Latin America", "Southeast Asia") gives and leaves out the same roles, and still shows in the list', stored.every(x => x[1] && x[2]) && /Warsaw, Poland/.test(show({ countries: ['Europe (other)'] })), JSON.stringify(stored));
    check('Location filter: a country left out leaves out the roles that are only there; one that can be done elsewhere too stays', show({ notCountries: ['Poland'] }).startsWith('Berlin, Germany; Warsaw, Poland | São Paulo') && !show({ notCountries: ['Poland', 'Germany'] }).includes('Warsaw') && placeNames(all[1]).join() === 'Germany,Poland', show({ notCountries: ['Poland'] }));
  }

  // the internships view every new profile starts with follows the country the person lives in (R-4.6-15)
  const { homeView, isHomeView, followCountry, DEFAULT_FILTER_SETS } = await import('../src/store.mjs');
  const n1 = new Store(dir); await n1.load(); const vs = n1.state.filterSets, start = structuredClone(vs[0]); const m1 = followCountry(vs, 'Germany'), de = structuredClone(vs[0]), m2 = followCountry(vs, 'Germany'), m3 = followCountry(vs, '');
  check('starting view: with no country set it names none and shows internships anywhere; it takes the country once one is set, and lets go of it when it is removed', start.name === 'Software internships' && !start.filters.countries && start.alert === true && m1 && de.name === 'Germany · software internships' && de.filters.countries.join() === 'Germany,Remote (global)' && de.alert === true && !m2 && m3 && JSON.stringify(vs[0]) === JSON.stringify(start) && vs.slice(1).every(v => !v.follows) && DEFAULT_FILTER_SETS[0].name === 'Software internships' && !JSON.stringify(DEFAULT_FILTER_SETS).includes('India'), JSON.stringify([start, de]));
  const own = [{ id: 'fs-india-intern', name: 'India · software internships', alert: true, filters: { stages: ['Internship'], countries: ['India'] } }, { ...structuredClone(start), name: 'Internships near me' }]; delete own[1].follows; const was = JSON.stringify(own);
  check('starting view: a saved filter that is already in someone\'s copy is never changed', !followCountry(own, 'Germany') && JSON.stringify(own) === was && isHomeView({ ...homeView('Nepal') }, 'Nepal') && !isHomeView(homeView('Nepal'), 'Kenya'));
  n1.state.filterSets = [{ id: 'fs-india-intern', name: 'India internships', alert: true, filters: {} }, { id: 'mine', name: 'India internships (mine)', alert: true, filters: { q: 'x' } }]; n1.touch(); await n1.save(); n1.db?.close();
  const n2 = new Store(dir); await n2.load(); check('starting view: a copy from version 1 still gets the India view its untouched one became, and it stays that', n2.state.filterSets[0].name === 'India · software internships' && !n2.state.filterSets[0].follows && n2.state.filterSets[0].filters.countries[0] === 'India' && n2.state.filterSets[1].filters.q === 'x'); n2.db?.close(); fs.rmSync(dir, { recursive: true, force: true });
}

// 7i. Reading a posting by section, skills with evidence (RULES.md R-4.1-01, R-4.1-03 to R-4.1-08; D2, D21)
{
  const SK = await import('../public/skills.mjs');
  const { readSkills } = await import('../src/enrich.mjs');
  const sec = (t, o) => SK.sectionsOf(t, o).filter(x => !x.head).map(x => `${x.kind}:${x.line}`);
  const phantom = 'About Phantom:\nWe raised a $150M Series C to build the wallet.\nRequirements:\n- 3+ years with Python and Go\n- Strong Postgres skills\nNice to have:\n- Kubernetes\nBenefits:\n- $1.5K monthly meal stipend\n- Go home knowing you did good work';
  const s1 = sec(phantom, { company: 'Phantom' });
  check('sections (R-4.1-01): each line takes the kind of the heading above it (company, required, optional)', s1[0].startsWith('company:') && s1[1] === 'required:3+ years with Python and Go' && s1.includes('optional:Kubernetes') && s1.at(-1).startsWith('company:Go home'), s1.join(' | '));
  check('sections (R-4.1-01): a heading and its first line on one line ("Requirements: Python") switch the section', SK.sectionsOf('Requirements: Python and SQL').some(x => x.kind === 'required' && x.line === 'Python and SQL'));
  check('sections (R-4.1-01): a line that says it is a plus is nice to have, for that line only', sec('Requirements:\nPython\nGo is a plus\nSQL').join('|') === 'required:Python|optional:Go is a plus|required:SQL');
  check('sections (R-4.1-01): no headings at all, the whole text is the role', sec('We build things in Rust. You will ship weekly.').every(x => x.startsWith('role:')));
  check('sections (R-4.1-01): a capitals line holding skills is not a heading', SK.headingKind('SQL, AWS, GCP') === '' && SK.headingKind('REQUIREMENTS') === 'required' && SK.headingKind('Preferred Qualifications:') === 'optional' && SK.headingKind('About the role') === 'role' && SK.headingKind('About Acme:') === 'company');
  const ph = SK.postingSkills({ title: 'Software Engineer Intern, Backend', description: phantom, company: 'Phantom' });
  const names = ph.map(s => s.name);
  check('skills (R-4.1-03, R-4.1-04): Phantom reads Python, Go and PostgreSQL (from "Postgres"), not C from "Series C" nor Go from "Go home"', names.includes('Python') && names.includes('Go') && names.includes('PostgreSQL') && !names.includes('C') && ph.find(s => s.name === 'Go').where === 'required', JSON.stringify(ph));
  check('skills (R-4.1-03, D2): a skill only on a nice-to-have line is "optional"', ph.find(s => s.name === 'Kubernetes')?.where === 'optional');
  check('skills (R-4.1-01): nothing is read from benefits (no pay, no skill from the stipend line)', !ph.some(s => s.where === 'company'));
  const lyft = SK.postingSkills({ title: 'Software Engineer Intern, Backend', description: 'About the role:\nGo home knowing your work shipped.\nCompensation:\n$34-$36/hour CAD', company: 'Lyft' }).map(s => s.name);
  check('word skills (R-4.1-04): Lyft "Go home" and "$34-$36/hour CAD" give neither Go nor CAD', !lyft.includes('Go') && !lyft.includes('CAD'), lyft.join());
  const amex = SK.postingSkills({ title: 'Senior Analyst, Risk Management', description: 'Responsibilities:\nReact to shifting priorities across American Express.\nOur Terran R vehicle needs you.\nRequirements:\nExcel at communication. Social security number handling.', company: 'Chubb' }).map(s => s.name);
  check('word skills (R-4.1-04): "React to", "American Express", "Terran R", "Excel at", "social security" are not skills', !['React', 'Express', 'R', 'Excel', 'Security'].some(n => amex.includes(n)), amex.join());
  const good = SK.postingSkills({ title: 'Backend Engineer', description: 'Requirements:\nGolang services, C/C++ and R programming\nReact Native, Express.js with Node.js\nApache Spark, MS Excel, RESTful APIs\nUnit testing and network engineering\nApplication security and secure coding', company: 'X' }).map(s => s.name);
  const want = ['Go', 'C', 'C++', 'R', 'React', 'Express', 'Node.js', 'Spark', 'Excel', 'REST', 'Testing', 'Networking', 'Security'];
  check('word skills (R-4.1-04): with their tech phrase they are read', want.every(n => good.includes(n)), want.filter(n => !good.includes(n)).join());
  const weak = SK.postingSkills({ title: 'Engineer', description: 'Requirements:\nKnowledge of Spark\nExperience with Unity', company: 'X' });
  check('word skills (R-4.1-04): a capitalised word in a requirement line with no evidence is read but not sure (never had or missing)', weak.find(s => s.name === 'Spark')?.sure === false && weak.find(s => s.name === 'Unity')?.sure === false);
  check('word skills (R-4.1-04): a word in the title is sure ("Go Developer")', SK.postingSkills({ title: 'Go Developer', description: 'Requirements:\nYou know Go', company: 'X' }).find(s => s.name === 'Go')?.sure === true);
  check('company name (R-4.1-03): the employer\'s own name is never a skill ("Snowflake" at Snowflake, "Robotics" at Bedrock Robotics)', !SK.postingSkills({ title: 'Engineer', description: 'Requirements:\nJoin Snowflake to build Snowflake features with Python', company: 'Snowflake' }).some(s => s.name === 'Snowflake') && !SK.postingSkills({ title: 'Engineer', description: 'About the role:\nAt Bedrock Robotics you will build things in Python', company: 'Bedrock Robotics' }).some(s => s.name === 'Robotics'));
  const deg = SK.postingSkills({ title: 'Technical Director, Electrical', description: 'Requirements:\nA bachelor\'s degree in Electrical Engineering\nStrong mechanical engineering fundamentals', company: 'GHD' }).map(s => s.name);
  check('degree subjects (R-4.1-05): "degree in Electrical Engineering" is the degree\'s field, "mechanical engineering fundamentals" stays a skill', !deg.includes('Electrical Engineering') && deg.includes('Mechanical Engineering'), deg.join());
  const lf = SK.postingSkills({ title: 'Engineer', description: 'Requirements:\nGoogle Cloud Platform, Amazon Web Services, K8s, ReactJS, NodeJS, large language models, natural language processing, sklearn, ASP.NET', company: 'X' }).map(s => s.name);
  check('long forms (R-4.1-03): Google Cloud, Amazon Web Services, K8s, ReactJS, NodeJS, LLMs, NLP, sklearn, ASP.NET are read', ['GCP', 'AWS', 'Kubernetes', 'React', 'Node.js', 'LLMs', 'NLP', 'scikit-learn', '.NET'].every(n => lf.includes(n)), lf.join());
  const v = SK.postingSkills({ title: 'Vessel IT Engineer', description: 'Requirements:\nJira, Jenkins, Ansible, Unix, Windows Server, Active Directory, TCP/IP, Cisco, Splunk, SIEM, Oracle Database, OOP, SAP and ServiceNow', company: 'Fuku' }).map(s => s.name);
  check('vocabulary (R-4.1-08, D21): Jira, Jenkins, Ansible, Unix, Windows Server, Active Directory, TCP/IP, Cisco, Splunk, SIEM, Oracle Database, OOP, SAP, ServiceNow', ['Jira', 'Jenkins', 'Ansible', 'Unix', 'Windows Server', 'Active Directory', 'TCP/IP', 'Cisco', 'Splunk', 'SIEM', 'Oracle Database', 'OOP', 'SAP', 'ServiceNow'].every(n => v.includes(n)), v.join());
  check('vocabulary (D21): SAP and ServiceNow are a technical group, "Enterprise software"', SK.skillInfo('SAP').group === 'Enterprise software' && SK.skillInfo('ServiceNow').tech === true && SK.SKILL_GROUPS.includes('Enterprise software'));
  check('vocabulary (R-4.1-08): an update can add a skill with its spellings', SK.addSkillWords([{ name: 'Made-up Lang', group: 'Languages', forms: ['madeuplang'] }]) === 1 && SK.skillInfo('madeuplang').canonical === 'Made-up Lang' && SK.postingSkills({ title: 'Dev', description: 'Requirements:\nMade-up Lang', company: 'X' }).some(s => s.name === 'Made-up Lang'));
  const tags = readSkills({ title: 'Data Protection Analyst', description: '', company: 'Octopus Energy', skills: ['Product & Technology', 'Python', 'Remote'] });
  check('source tags (R-4.1-06): a board\'s tag counts only when the vocabulary knows it or it looks technical', tags.find(s => s.name === 'Python')?.sure === true && tags.find(s => s.name === 'Product & Technology')?.sure === false && tags.find(s => s.name === 'Remote')?.sure === false, JSON.stringify(tags));
  check('résumé (R-4.4-02): the résumé reader shares the word rules ("Languages: Python, Go, C" reads Go and C; "Go home" does not)', ['Go', 'C'].every(n => SK.extractSkills('Languages: Python, Go, C').some(s => s.name === n)) && !SK.extractSkills('Go home early').some(s => s.name === 'Go'));
}

// 7j. Years, degree, visa and places, read only where the posting speaks about the role (R-4.1-09, R-4.1-11 to R-4.1-15)
{
  const T = await import('../src/taxonomy.mjs');
  const { inferCountry } = await import('../src/enrich.mjs');
  const P = await import('../src/posting.mjs');
  const y = (title, text) => T.yearsOf(title, text);
  check('years (R-4.1-09): "110+ year legacy" in the company part is not years of experience', y('Software Engineer Intern', 'About us:\nBacked by a 110+ year legacy.\nRequirements:\nPython') === null);
  check('years (R-4.1-09): "Ideally 8+ years" is a preference', y('Senior Solutions Architect', 'Requirements:\nIdeally 8+ years of experience').sure === 'preferred');
  const asm = y('Senior Engineer II', "Qualifications:\n10+ years of experience with a Bachelor's, or 4+ with a Master's, or 3+ with a PhD");
  check('years (R-4.1-09): options by degree keep the lowest as the minimum and each in byDegree', asm.min === 3 && asm.byDegree[2] === 10 && asm.byDegree[3] === 4, JSON.stringify(asm));
  check('years (R-4.1-09): "less than 2 years" and "up to 2 years" are a maximum, never a minimum', y('SWE Intern', 'Requirements:\nLess than 2 years of professional experience').min === null && y('SWE', 'Requirements:\nUp to 2 years of experience').max === 2);
  check('years (R-4.1-09): "5+ years overall, including 2+ in Go" is 5', y('SWE', 'Requirements:\n5+ years of experience overall, including 2+ years in Go').min === 5);
  check('years (R-4.1-09): "3+ years studying" is not experience', y('Intern', 'Requirements:\n3+ years studying computer science') === null);
  check('years (R-4.1-09): years in a role line with no requirement word are unsure; with one, stated', y('Dev', 'You have 4+ years building APIs.')?.sure === 'stated' && y('Dev', 'Engineers here typically spend 4+ years building APIs.')?.sure === 'unsure' && y('Dev', 'Our engineers average 6 years of experience in the field.') === null);
  check('years (R-4.1-09): "Experience: Any (new grads ok)" is 0 and no maximum', JSON.stringify([y('Dev', 'Experience: Any (new grads ok)').min, y('Dev', 'Experience: Any (new grads ok)').max]) === '[0,null]');
  check('years implied (R-4.1-09): an internship is 0 to 0 and an entry-level line 0 to 1, kept apart from the stated years', JSON.stringify(T.yearsImplied('Intern', '', 'Intern')) === '{"min":0,"max":0}' && T.yearsImplied('Dev', 'This is an entry-level role.', 'Not stated').max === 1);
  // degree (R-4.1-13)
  const dg = d => P.degreeOf({ title: 'Engineer', description: d });
  check('degree (R-4.1-13): "BS or MS" and "BS, MS, or PhD" ask for the lowest, a bachelor\'s', dg('Requirements:\nBS or MS in Computer Science').l === 2 && dg('Requirements:\nBS, MS, or PhD in a related field').l === 2);
  check('degree (R-4.1-13): "MS or PhD (or equivalent experience)" is a master\'s with a way round', dg('Minimum qualifications: MS or PhD in Computer Science (or equivalent experience).').l === 3 && dg('Minimum qualifications: MS or PhD in Computer Science (or equivalent experience).').alt === 1);
  check('degree (R-4.1-13): a team biography or the company part is never read ("AI PhDs from MIT and Stanford")', dg('About us:\nOur founders are AI PhDs from MIT and Stanford, and we require excellence.\nRequirements:\nPython') === null);
  // visa (R-4.1-12)
  check('visa (R-4.1-12): a "Visa Sponsorship" heading over "Employer will not sponsor" is No sponsorship (Boeing)', T.visaOf('Visa Sponsorship\nEmployer will not sponsor applicants for employment visa status.') === 'No sponsorship');
  check('visa (R-4.1-12): a heading alone is not a statement', T.visaOf('Visa sponsorship\nWe are a team of builders.') === 'Not stated');
  check('visa (R-4.1-12): "No clearance is required" is not a clearance (IRS CAS developer)', T.visaOf('No clearance is required for this role.') === 'Not stated');
  check('visa (R-4.1-12): "Citizens / clearance only" is split into Citizens only, US persons only and Security clearance', T.visaOf('Must be a United States citizen.') === 'Citizens only' && T.visaOf('Must be a U.S. Citizen or Permanent Resident (ITAR).') === 'US persons only' && T.visaOf('Active Top Secret clearance required.') === 'Security clearance');
  check('visa (R-4.1-12): "may sponsor" wording is read as unsure', T.maySponsor('Sponsorship may be available for exceptional candidates.') && !T.maySponsor('We do not sponsor visas.'));
  // places (R-4.1-15)
  check('places (R-4.1-15): "Berlin, DE" is Germany, not Delaware; "Pune, IN" is India, not Indiana; "Manchester, NH" stays US', inferCountry('Berlin, DE') === 'Germany' && inferCountry('Pune, IN') === 'India' && inferCountry('Manchester, NH') === 'United States');
  const pl = P.placesOf({ location: 'United States; Canada' }).map(p => p.c);
  check('places (R-4.1-15): every country a location names is kept, not only the first (ClickHouse)', pl.includes('United States') && pl.includes('Canada'), pl.join());
}

// 7k. Honest "not stated" and "not read" (R-4.1-02, R-4.1-10, R-4.1-14, R-4.1-18; D20)
{
  const T = await import('../src/taxonomy.mjs');
  const E = await import('../src/enrich.mjs');
  const U = await import('../src/util.mjs');
  const P = await import('../src/posting.mjs');
  const wm = (loc, text = '', title = '', remote) => T.workModeOf(loc, text, remote, title);
  check('work mode (R-4.1-14): a location alone is not "On-site"; it is "Not stated"', wm('Seattle, WA') === 'Not stated' && wm('') === 'Not stated');
  check('work mode (R-4.1-14): a title tag, the location\'s words, a sentence about the role, then the source\'s flag', wm('Seattle', '', 'Engineer (Hybrid)') === 'Hybrid' && wm('Remote - US') === 'Remote' && wm('New York', 'About the role:\nThis role is hybrid, 3 days a week in the office.') === 'Hybrid' && wm('Austin', '', '', true) === 'Remote');
  check('work mode (R-4.1-14): "LOCATION: On-site in New York City" is On-site; "remote-first company" in the company part is not Remote', wm('', 'Location: On-site in New York City') === 'On-site' && wm('London', 'About us:\nWe are a remote-first company.') === 'Not stated');
  check('level (R-4.1-10): nothing says, so "Not stated", never "Mid"', E.inferLevel('Full Stack Software Engineer', 'Build web apps.') === 'Not stated');
  check('level (R-4.1-10): "lead" alone is Senior, "Associate Architect" Mid, "architect" alone Senior', E.inferLevel('Lead Engineer') === 'Senior' && E.inferLevel('Associate Architect Fullstack') === 'Mid' && E.inferLevel('Solutions Architect') === 'Senior' && E.inferLevel('Principal Engineer') === 'Senior+');
  check('dates (R-4.1-18): a time of exactly midnight UTC is a date, not a minute', U.precisionOf('2026-12-03T00:00:00.000Z') === 'date' && U.precisionOf('2026-12-03T00:00:00Z') === 'date' && U.precisionOf('2026-12-03T14:05:00Z') === 'minute' && U.precisionOf(1764720000) === 'date' && U.honestPrecision('2026-12-03T00:00:00.000Z', 'minute') === 'date');
  const { mergeInto } = await import('../src/dedupe.mjs');
  const jm = { title: 'Dev', company: 'Acme', sources: [], urls: [], skills: [], emails: [], description: '', postedAt: '2026-12-05T00:00:00.000Z', precision: 'date' };
  mergeInto(jm, { title: 'Dev', company: 'Acme', source: 'x', url: 'https://x.example/u', skills: [], emails: [], description: '', postedAt: '2026-12-01T10:00:00Z', precision: 'minute' });
  check('dates (R-4.1-18): an exact time beats a date only when it falls on or after that date', jm.postedAt === '2026-12-05T00:00:00.000Z');
  check('not read (R-4.1-02): under 300 characters of the posting\'s own text (the company part not counted) is "not read"', !P.readPosting({ title: 'Analyst', description: 'Category: software' }).rd && !P.readPosting({ title: 'Dev', company: 'Acme', description: 'About Acme:\n' + 'Acme makes great things for everyone. '.repeat(20) + '\nThe role:\nBuild.' }).rd && P.readPosting({ title: 'Dev', description: 'You will build services. '.repeat(20) }).rd === 1);
  // filters: include not stated, on by default, one switch each
  const { matches, normalizeFilters, EMPTY_FILTERS } = await import('../public/filters.mjs');
  const notStated = { title: 'Dev', type: 'Full-time', level: 'Not stated', workMode: 'Not stated' };
  const entry = { title: 'Dev', type: 'Full-time', level: 'Entry', workMode: 'Remote' };
  check('filters (R-4.1-10): a level choice includes roles whose level is not stated, while the switch is on (default)', EMPTY_FILTERS.stageUnknown === true && matches(notStated, { stages: ['Entry'] }) && !matches(notStated, { stages: ['Entry'], stageUnknown: false }) && matches(entry, { stages: ['Entry'], stageUnknown: false }));
  check('filters (R-4.1-10): a choice of only Internship is about the type, so it never brings in not-stated levels', !matches(notStated, { stages: ['Internship'] }));
  check('filters (R-4.1-14): a work-mode choice includes roles that do not say, while the switch is on (default)', EMPTY_FILTERS.modeUnknown === true && matches(notStated, { workModes: ['Remote'] }) && !matches(notStated, { workModes: ['Remote'], modeUnknown: false }) && matches(entry, { workModes: ['Remote'], modeUnknown: false }));
  check('filters (R-4.1-14): an old view with "Not stated" as a work-mode option becomes the switch', normalizeFilters({ workModes: ['Remote', 'Not stated'] }).workModes.join() === 'Remote' && normalizeFilters({ workModes: ['Remote', 'Not stated'] }).modeUnknown === true && normalizeFilters({ notWorkModes: ['Not stated'] }).modeUnknown === false);
  check('filters (R-4.1-15): every country of a role counts', matches({ country: 'Canada', countries: ['Canada', 'United States'] }, { countries: ['United States'] }));
}

// 7l. Outcomes that needed these facts: computing unsure, "Not computing work", enrolment, another language, may sponsor, up to N
{
  const O = await import('../public/outcome.mjs');
  const india = { skills: ['Python'], yearsExp: 0, gradYear: 2027, country: 'India', degree: 'Bachelor', experience: [] };
  const NOW = Date.parse('2026-12-11T12:00:00Z');
  const P = (p = {}) => O.personOf({ ...india, ...p }, { yearsAbove: 2, source: {} }, NOW);
  const job = (j = {}) => ({ id: 'r1', title: 'Software Engineer', company: 'Acme', type: 'Full-time', level: 'Entry', cs: true, yearsMin: 0, skills: [], ...j });
  const pf = (x = {}) => ({ rd: 1, pl: [{ t: 'Pune, India', c: 'India' }], ...x });
  const un = O.outcomeOf(job({ title: 'Business Analyst', cs: null, csWhy: 'Not sure this is computing work: the title does not say what kind of work, and the posting does not settle it.' }), pf(), P());
  check('computing unsure (R-4.2-11): a close call with its reason line, never set aside', un.o === 'close' && un.open[0].f === 'computing' && un.open[0].unsure && /^Not sure this is computing work/.test(un.open[0].line), JSON.stringify(un.open));
  check('computing unsure (R-4.2-11): never pushes an alert, a computing Fit does', !O.alertable(job({ cs: null }), { o: 'fit', placeIn: true }, P()) && O.alertable(job(), { o: 'fit', placeIn: true }, P()));
  const marked = O.outcomeOf(job(), pf(), P({ notComputing: [{ id: 'r1', title: 'Software Engineer' }] }));
  check('"Not computing work" (R-4.2-14, D10): the person\'s mark sets the role aside for them, with their words', marked.o === 'aside' && marked.rule === 'notcs' && marked.why === 'You marked this as not computing work.');
  const it = j => job({ title: 'Software Engineering Intern', type: 'Internship', level: 'Intern', ...j });
  const grad = P({ gradYear: 2025, yearsExp: 1 });
  check('internships (R-4.5-08): a graduate is set aside when the posting asks that you are still enrolled', O.outcomeOf(it(), pf({ en: 1 }), grad).rule === 'enrolled' && O.outcomeOf(it(), pf(), grad).o === 'fit');
  check('internships (R-4.5-08): a student, a term after graduating and enrolment asked: set aside; without enrolment wording: a check line', O.outcomeOf(it({ terms: ['Summer 2028'] }), pf({ en: 1 }), P()).rule === 'enrolled' && O.outcomeOf(it({ terms: ['Summer 2028'] }), pf(), P()).open?.[0].f === 'term');
  check('internships (R-4.5-08): a Winter or Spring term in the graduation year fits (how Indian final-semester internships run)', O.outcomeOf(it({ terms: ['Spring 2027'] }), pf(), P()).o === 'fit');
  const de = O.outcomeOf(job(), pf({ wl: 'German' }), P());
  check('language (R-4.5-14): a posting written in another language is a close call for someone who does not list it', de.o === 'close' && de.open[0].line.startsWith('The posting is written in German') && O.outcomeOf(job(), pf({ wl: 'German' }), P({ languages: ['English', 'German'] })).o === 'fit');
  const may = O.outcomeOf(job(), pf({ wi: 'United States', pl: [{ t: 'Austin', c: 'United States' }], msp: 1 }), P({ mayWorkIn: ['United States'], country: 'India' }));
  const may2 = O.outcomeOf(job(), pf({ wi: 'United States', msp: 1, pl: [] }), P());
  check('may sponsor (R-4.5-05): "may sponsor in some cases" is a check for the person, not a set-aside', may2.o === 'close' && may2.open[0].f === 'workright' && /may sponsor visas in some cases/.test(may2.open[0].line) && may.o === 'fit', JSON.stringify([may2.o, may2.open, may.o]));
  check('up to N years (R-4.1-09, R-4.5-10): only a maximum stated is not a close call for a fresher', O.outcomeOf(job({ yearsMin: null, yearsMax: 2, title: 'Developer', level: 'Not stated' }), pf(), P()).o === 'fit');
  const lvBare = O.outcomeOf(job({ yearsMin: null, title: 'Developer', level: 'Not stated' }), pf(), P());
  check('level not stated (R-4.5-11): an entry-level line in the posting says what level it wants', O.outcomeOf(job({ yearsMin: null, title: 'Developer', level: 'Not stated' }), pf({ jr: 1 }), P()).o === 'fit' && !O.outcomeOf(job({ yearsMin: null, title: 'Developer', level: 'Not stated' }), pf({ jr: 1 }), P()).cautions.includes('Level not stated.'));
  check('level not stated (decided 2026-12-11): nothing states the level, everything else lines up: a Fit that says "Level not stated", never a close call for that alone', lvBare.o === 'fit' && !lvBare.open.length && lvBare.cautions.includes('Level not stated.'), JSON.stringify([lvBare.o, lvBare.open, lvBare.cautions]));
  const lvPlus = O.outcomeOf(job({ yearsMin: null, title: 'Developer', level: 'Not stated' }), pf({ wl: 'German' }), P());
  check('level not stated (decided 2026-12-11): with one other open fact it is a close call for that fact alone, not "Not settled"', lvPlus.o === 'close' && lvPlus.open.length === 1 && lvPlus.open[0].f === 'language' && !lvPlus.notSettled, JSON.stringify(lvPlus.open));
  check('years unsure (R-4.5-10): years read outside the requirement lines are at most a close call; a senior title still sets aside', O.outcomeOf(job({ yearsMin: 8, title: 'Developer' }), pf({ yu: 1 }), P()).o === 'close' && O.outcomeOf(job({ yearsMin: 8, title: 'Senior Developer' }), pf({ yu: 1 }), P()).rule === 'senior');
  check('years by degree (R-4.5-10): the person\'s degree picks the figure ("10 with a Bachelor\'s, 4 with a Master\'s")', O.outcomeOf(job({ yearsMin: 4 }), pf({ yd: { 2: 10, 3: 4 } }), P({ yearsExp: 5 })).rule === 'years' && O.outcomeOf(job({ yearsMin: 4 }), pf({ yd: { 2: 10, 3: 4 } }), P({ yearsExp: 5, degree: 'Master' })).o === 'fit');
}

// 8. a change that keeps the same count is still saved; an oversized upload is refused
{
  const os = await import('node:os'); const path = await import('node:path'); const zlib = await import('node:zlib');
  const dir2 = path.join(os.tmpdir(), `lookout-test-key-${process.pid}`); fs.rmSync(dir2, { recursive: true, force: true });
  const a = new Store(dir2); await a.load();
  const { job } = a.ingest({ source: 'ats', title: 'Backend Engineer', company: 'Bramblecode', url: 'https://jobs.example/bramblecode/9', location: 'Remote', description: 'Build services in Python with SQL and Docker. '.repeat(8), postedAt: new Date().toISOString(), precision: 'minute' });
  a.touch(); await a.save();
  const before = job.skills.map(s => s.name).join(); job.skills[0] = { ...job.skills[0], name: 'Elixir' };
  job.description = job.description.replace('Python', 'Erlang'); // same length, different text
  a.touch(); await a.save(); a.db?.close();
  const b = new Store(dir2); await b.load(); const again = b.byId.get(job.id);
  check('a swapped skill and a same-length edit survive a restart', again?.skills[0].name === 'Elixir' && /Erlang/.test(again.description) && before !== again.skills.map(s => s.name).join(), again?.skills.map(s => s.name).join());
  check('the history record is saved with everything else', (() => { b.state.history.bramblecode = { name: 'Bramblecode', funding: [], boardAt: null, roles: [] }; return true; })());
  b.touch(); await b.save(); b.db?.close();
  const c = new Store(dir2); await c.load(); check('...and comes back after a restart', c.state.history?.bramblecode?.name === 'Bramblecode'); c.db?.close();
  fs.rmSync(dir2, { recursive: true, force: true });

  // a .docx whose text unpacks to 60 MB from a few kilobytes
  const { resumeText } = await import('../src/resume.mjs');
  const name = Buffer.from('word/document.xml'); const packed = zlib.deflateRawSync(Buffer.alloc(60e6, 0x41));
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(packed.length, 18); local.writeUInt16LE(name.length, 26);
  const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(8, 10); cen.writeUInt32LE(packed.length, 20); cen.writeUInt16LE(name.length, 28); cen.writeUInt32LE(0, 42);
  const cenAt = 30 + name.length + packed.length; const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + name.length, 12); end.writeUInt32LE(cenAt, 16);
  const bomb = Buffer.concat([local, name, packed, cen, name, end]);
  let msg = ''; try { resumeText(bomb, 'resume.docx'); } catch (e) { msg = e.message; }
  check('a small file that unpacks into something huge is refused', /more than 40 MB/.test(msg), `${(bomb.length / 1024).toFixed(0)} KB file: ${msg}`);
}

// The résumé reader, on a made-up résumé: sections, where one entry ends and the next begins, dates, employers
{
  const { parseResume, readDoc } = await import('../src/resume.mjs');
  const T = '\t';
  const text = ['Sam Example', 'Backend Engineer', 'sam@example.com | +1 555 010 0199 | github.com/sam-example', '',
    'EXPERIENCE', `Northwind Cloud, Seattle — Software Engineering Intern (Backend)${T}Jun 2025 – Aug 2025`, '• Built a retry worker in Go and Redis.', '• Added 24 integration tests.', '',
    'Quillfeather Labs', `Data Engineer${T}Jan 2023 – Present`, '• Ran the nightly pipelines in Python and SQL.', '',
    'PROJECTS', `LogPulse: Lightweight Log Aggregator | GitHub${T}2024`, 'Go, Kafka, PostgreSQL, Docker', '• Shipped a single-binary collector.', '',
    'Tidewatch (Python, FastAPI)', '• A tide table API.', '',
    'EDUCATION', `Degree${T}Institute${T}CGPA${T}Year`, `B.Tech Computer Science${T}Example Institute of Technology${T}8.1${T}2019 - 2023`, `Class XII${T}CBSE Board${T}91%${T}2019`, '',
    'CGPA: 8.1/10', 'TECHNICAL SKILLS', 'Languages: Python, Go, SQL', 'Tools: Docker, Kafka, PostgreSQL'].join('\n');
  const r = parseResume(text);
  check('résumé: name, headline and contact details', r.name === 'Sam Example' && r.headline === 'Backend Engineer' && r.email === 'sam@example.com' && r.links.some(u => /github\.com\/sam-example/.test(u)), `${r.name} | ${r.headline}`);
  check('résumé: each job has its title, its employer and its dates', r.experience.length === 2 && r.experience[0].role === 'Software Engineering Intern (Backend)' && /Northwind Cloud/.test(r.experience[0].org) && r.experience[0].from === 'Jun 2025' && r.experience[0].to === 'Aug 2025' && r.experience[0].months === 3 && r.experience[0].internship
    && r.experience[1].role === 'Data Engineer' && r.experience[1].org === 'Quillfeather Labs' && r.experience[1].to === 'Present', JSON.stringify(r.experience.map(x => [x.role, x.org, x.from, x.to])));
  check('résumé: an internship is listed but does not count as years of work; the job does', r.yearsExp >= 2);
  check('résumé: projects keep their name, year and stack, without the link label', r.projects.length === 2 && r.projects[0].name === 'LogPulse: Lightweight Log Aggregator' && r.projects[0].year === '2024' && r.projects[0].stack.includes('Kafka') && r.projects[1].name === 'Tidewatch' && r.projects[1].stack.join() === 'Python,FastAPI', JSON.stringify(r.projects));
  check('résumé: a table of education is read by its column labels', r.education.length === 2 && r.education[0].degree === 'B.Tech Computer Science' && r.education[0].school === 'Example Institute of Technology' && r.education[0].grade === 'CGPA 8.1' && r.education[0].start === 2019 && r.education[0].end === 2023 && r.education[0].level === 'Bachelor' && r.education[1].school === 'CBSE Board' && r.education[1].level === 'School' && r.degree === 'Bachelor' && r.gradYear === 2023, JSON.stringify(r.education));
  const gr = line => parseResume(['Sam Example', 'EDUCATION', 'Example Institute of Technology', `B.Tech Computer Science, 2022 - 2026`, line, 'SKILLS', 'Python'].join('\n')).education[0]?.grade;
  check('résumé: a grade keeps its word when it has no scale of its own, and nothing is added to one that has', gr('CGPA: 8.6') === 'CGPA 8.6' && gr('C.G.P.A. - 8.6') === 'CGPA 8.6' && gr('GPA 3.4') === 'GPA 3.4' && gr('CGPA: 8.6/10') === '8.6/10' && gr('Percentage: 86%') === '86%', ['CGPA: 8.6', 'C.G.P.A. - 8.6', 'GPA 3.4', 'CGPA: 8.6/10', 'Percentage: 86%'].map(gr).join(' | '));
  check('résumé: a line in capitals with figures in it is not taken for a heading', r.skills.some(s => s.name === 'Kafka') && r.skills.some(s => s.name === 'Python'));
  // the same job written three other ways
  const ways = [['Software Engineer, Acme Robotics', 'May 2021 - July 2023'], [`Acme Robotics${T}Pune, India`, `Software Engineer${T}May 2021 - July 2023`], ['Software Engineer | Acme Robotics | 05/2021 - 07/2023']];
  check('résumé: title and employer are found whichever comes first and wherever the dates sit', ways.every(w => { const x = parseResume(['Sam Example', 'EXPERIENCE', ...w, '• Built things in Python.'].join('\n')).experience[0]; return x && x.role === 'Software Engineer' && x.org === 'Acme Robotics' && /2021/.test(x.from) && /2023/.test(x.to); }), ways.map(w => JSON.stringify(parseResume(['Sam Example', 'EXPERIENCE', ...w, '• Built things in Python.'].join('\n')).experience[0] || null)).join(' '));
  check('résumé: a sentence about the work is never taken for a job', parseResume(['Sam Example', 'EXPERIENCE', 'Software Engineer, Acme Robotics', 'May 2021 - July 2023', 'Developed and shipped a billing service used by four teams', 'Mentored two interns through their first release'].join('\n')).experience.length === 1);

  // A made-up résumé laid out the way one real one was: named pieces of work under a job, a heading with a note
  // in brackets after it, skills listed with brackets, and no line that says what each project was built with.
  const ln = (s, o = {}) => ({ t: s.split(T).join(' '), cols: s.split(T), bullet: s.startsWith('• '), bold: false, size: 10, x: 30, sp: false, page: 1, style: '', ...o });
  const laid = [
    ln('SAM EXAMPLE', { size: 18, bold: true }),
    ln('EXPERIENCE', { bold: true, sp: true }),
    ln(`NORTHWIND CLOUD${T}Pune, India`, { size: 11 }),
    ln(`Software Engineer | Full Stack Developer${T}(Mar, 2025 – July 2026)`),
    ln('Ledgerline — Internal Billing Platform', { bold: true }),
    ln('• Built the invoicing service using Node.js, Prisma ORM and PostgreSQL.'),
    ln('• Cut report time from minutes to seconds.'),
    ln('Callboard — Voice Menu Platform (Inbound & Outbound)', { bold: true }),
    ln('• Wrote the endpoints in Express and the dashboards with Recharts.'),
    ln('Key achievements', { bold: true }),
    ln('• Won the internal demo day.'),
    ln('PERSONAL PROJECTS (IN ACTIVE DEVELOPMENT: JULY 2026 – PRESENT)', { bold: true, sp: true }),
    ln('Offline Dictation Tool ↗ example.dev/dictation', { bold: true }),
    ln('• Writing the audio pipeline in Rust.'),
    ln('SKILLS', { bold: true, sp: true }),
    ln('Languages & Frameworks: TypeScript, Rust, Flutter (Dart), Express.js, Prisma ORM'),
    ln('Tooling: AI harnesses (Cursor, Claude Code), Chart libraries (Recharts, D3.js'),
  ];
  // A project's description set in from the left edge with no bullet character (a PDF that draws its bullets): the
  // last description line must not open an entry and swallow the next project's heading (2026-12-12, a made-up CV)
  { const pl = [ln('Asha Example', { bold: true, size: 18 }), ln('asha@example.com'), ln('PROJECTS', { bold: true, sp: true }),
      ln(`Campus Market | FastAPI, React, PostgreSQL, Docker${T}2025`, { x: 51 }),
      ln('A buy-and-sell site for students, used by about 300 students on campus', { x: 65 }),
      ln('Search with PostgreSQL full-text indexes; deployed with Docker on a small Linux server', { x: 65 }),
      ln(`Train Delay Predictor | Python, Pandas, scikit-learn${T}2026`, { x: 51 }),
      ln('Predicts late arrivals from public timetable data; gradient boosting model, 0.81 AUC', { x: 65 }),
      ln('SKILLS', { bold: true, sp: true, x: 51 }), ln('Languages: Python, SQL, TypeScript', { x: 51 })];
    const pr = parseResume({ lines: pl, links: [], text: pl.map(l => l.t).join('\n'), kind: 'pdf' }).projects;
    check('résumé: an indented description line with no bullet stays with its project; the next heading is a project of its own', pr.length === 2 && pr[0].name === 'Campus Market' && pr[0].year === '2025' && pr[1].name === 'Train Delay Predictor' && pr[1].year === '2026' && pr[1].stack.join() === 'Python,Pandas,scikit-learn', JSON.stringify(pr.map(p => [p.name, p.year, p.stack]))); }
  const d2 = parseResume({ lines: laid, links: [], text: laid.map(l => l.t).join('\n'), kind: 'pdf' });
  const pj = n => d2.projects.find(x => x.name.startsWith(n));
  check('résumé: work named under a job is a project of that job, not another job', d2.experience.length === 1 && d2.experience[0].role === 'Software Engineer' && d2.experience[0].org === 'NORTHWIND CLOUD' && pj('Ledgerline')?.at === 'NORTHWIND CLOUD' && pj('Callboard')?.at === 'NORTHWIND CLOUD' && !pj('Key'), JSON.stringify([d2.experience.map(x => x.title), d2.projects.map(x => [x.name, x.at])]));
  // (a bare "Express" with no Node.js or TypeScript beside it is a word the shared reader does not count, R-4.1-04 and
  // R-4.4-02; the skills list's "Express.js" still gives it)
  check('résumé: a project with no stack line gets the skills its own points name, in order', pj('Ledgerline')?.stack.join() === 'Node.js,Prisma ORM,PostgreSQL' && pj('Callboard')?.stack.join() === 'Recharts' && d2.skills.some(s => s.name === 'Express'), JSON.stringify([d2.projects.map(x => x.stack), d2.skills.map(s => s.name)]));
  check('résumé: a heading with a note in brackets is still a heading, and a link after a name is not part of the name', d2.projects.length === 3 && pj('Offline')?.name === 'Offline Dictation Tool' && pj('Offline').at === '' && pj('Offline').stack.join() === 'Rust', JSON.stringify(d2.projects.map(x => x.name)));
  const sk = d2.skills.map(s => s.name);
  check('résumé: brackets in a skills list are opened, not left as broken pieces', ['Flutter', 'Dart', 'Express', 'Cursor', 'Claude Code', 'Recharts', 'D3.js', 'Prisma ORM'].every(n => sk.includes(n)) && !sk.some(n => /[()]/.test(n)) && !sk.includes('AI harnesses'), sk.join(', '));
  { const { extractSkills } = await import('../public/skills.mjs'); const has = t => extractSkills(t).some(s => s.name === 'Embedded');
    check('skills: "embedded" in a sentence is not the Embedded skill; "Embedded systems" and a listed "Embedded" are', !has('Shipped as an embedded, persistent widget.') && !has('You will be embedded with the product team') && has('Embedded systems in C') && has('Skills: Embedded, Firmware')); }

  // A PDF stores glyphs at positions, not words. This hand-made one draws "Low-Latency" as three runs that touch,
  // "Remote Platform" as two runs a space apart, and sets a letter spacing that must end with its "q ... Q" block.
  const helv = { L: 556, o: 556, w: 722, '-': 333, a: 556, t: 278, e: 556, n: 556, c: 500, y: 500, R: 722, m: 833, P: 667, l: 222, f: 278, r: 333, ' ': 278 };
  const wd = s => [...s].reduce((a, ch) => a + (helv[ch] ?? 556), 0) / 1000 * 12; let x = 72; const at = s => { const here = x; x += wd(s); return `BT /F1 12 Tf 1 0 0 1 ${here.toFixed(2)} 720 Tm (${s}) Tj ET\n`; };
  let stream = 'q 5 Tc BT /F1 12 Tf 1 0 0 1 400 760 Tm (X) Tj ET Q\n' + at('Low') + at('-') + at('Latency'); x = 72;
  const at2 = (s, y) => { const here = x; x += wd(s); return `BT /F1 12 Tf 1 0 0 1 ${here.toFixed(2)} ${y} Tm (${s}) Tj ET\n`; };
  stream += at2('Remote', 700); x += 0.278 * 12; stream += at2('Platform', 700);
  stream += 'BT /F1 12 Tf 1 0 0 1 72 680 Tm (A made-up line that is long enough for the reader to accept this file as real text.) Tj ET\n';
  const pdf = Buffer.from(`%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >> endobj\n4 0 obj << /Length ${stream.length} >>\nstream\n${stream}endstream\nendobj\n5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n`, 'latin1');
  const doc = readDoc(pdf, 'made-up.pdf'); const got = doc.lines.map(l => l.t);
  check('PDF: runs of glyphs that touch are one word, runs a space apart are two', got.includes('Low-Latency') && got.includes('Remote Platform'), got.join(' / ').slice(0, 120));

  // Which link is the person's own site. Both copies of sortLinks are checked: the server's, and the page's
  // (taken from public/app.js as it is, so the two cannot drift apart unnoticed).
  const { sortLinks: serverSort } = await import('../src/scan.mjs');
  const appJs = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const pageSort = new Function(`${appJs.slice(appJs.indexOf('const NOT_SITE'), appJs.indexOf('\nconst lvlOf'))}\nreturn sortLinks;`)();
  const both = (input, ok) => { const a = serverSort(input), b = pageSort(input); return ok(a) && ok(b) ? '' : JSON.stringify({ server: a, page: b }); };
  // (a) a made-up PDF: GitHub and LinkedIn as hyperlinks in the header, a project's page as a hyperlink on the
  // first project's line, and one hyperlink drawn where there is no text. Its links carry no place but their box.
  const line = (s, y, size = 10) => `BT /F1 ${size} Tf 1 0 0 1 72 ${y} Tm (${s}) Tj ET\n`;
  const st2 = line('Asha Example', 760, 18) + line('asha@example.com | GitHub | LinkedIn', 740) + line('PROJECTS', 700, 12) + line('SomeProject | Live demo', 680)
    + line('- Built an offline tide table in Rust and Python for the harbour club.', 665) + line('EXPERIENCE', 640, 12) + line('Software Engineer, Northwind Cloud  2023 - 2024', 620) + line('- Built a retry worker in Go and Redis.', 605);
  const annot = (id, rect, uri) => `${id} 0 obj << /Type /Annot /Subtype /Link /Rect [${rect}] /A << /S /URI /URI (${uri}) >> >> endobj\n`;
  const pdf2 = Buffer.from(`%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R /Annots [6 0 R 7 0 R 8 0 R 9 0 R] >> endobj\n4 0 obj << /Length ${st2.length} >>\nstream\n${st2}endstream\nendobj\n5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n`
    + annot(6, '170 737 200 749', 'https://github.com/asha-example') + annot(7, '205 737 245 749', 'https://www.linkedin.com/in/asha-example?lipi=urn%3Ali%3Apage') + `8 0 obj << /Type /Annot /Subtype /Link /Rect [150 677 200 689] /A 10 0 R >> endobj\n10 0 obj << /S /URI /URI (https://asha-example.github.io/SomeProject) >> endobj\n`
    + annot(9, '400 300 480 312', 'https://loose.example/notes'), 'latin1');
  const rA = parseResume(readDoc(pdf2, 'made-up.pdf')); const placeA = u => rA.linkPlaces.find(x => x.url.includes(u))?.place;
  check('links: a PDF hyperlink is placed on the line it is drawn over (header, project), or left unplaced', placeA('github.com/asha') === 'contact' && placeA('linkedin.com/in/asha') === 'contact' && placeA('SomeProject') === 'projects' && placeA('loose.example') === 'unplaced', JSON.stringify(rA.linkPlaces));
  const failA = both(rA.linkPlaces, s => s.github === 'https://github.com/asha-example' && s.linkedin === 'https://www.linkedin.com/in/asha-example' && s.portfolio === '' && s.other.some(u => /asha-example\.github\.io\/SomeProject/.test(u)) && s.other.some(u => /loose\.example/.test(u)));
  check('links: GitHub in the header and a project page in the first project: GitHub set, no site, the page in other links', !failA, failA);
  check('links: the project keeps its own link', rA.projects[0]?.name === 'SomeProject' && rA.projects[0].link === 'https://asha-example.github.io/SomeProject', JSON.stringify(rA.projects));
  // (b) a site of their own in the header is their site
  const rB = parseResume(['Asha Example', 'asha@example.com | ashaexample.dev | github.com/asha-example', '', 'PROJECTS', 'SomeProject | https://asha-example.github.io/SomeProject', '• Built an offline tide table in Rust.'].join('\n'));
  const failB = both(rB.linkPlaces, s => s.portfolio === 'https://ashaexample.dev' && s.github === 'https://github.com/asha-example' && s.other.includes('https://asha-example.github.io/SomeProject'));
  check('links: a personal site in the header is "Your site"; a project page below is not', !failB, failB);
  // (c) "Portfolio:" in the header, even on a project host; a "Website:" line under a project is still the project's
  const rC = parseResume(['Asha Example', 'Data Analyst', 'Portfolio: https://asha-example.github.io/work | asha@example.com', '', 'PROJECTS', 'Tidewatch', 'Website: https://tidewatch.example.net', '• A tide table API in Python.'].join('\n'));
  const failC = both(rC.linkPlaces, s => s.portfolio === 'https://asha-example.github.io/work' && s.other.includes('https://tidewatch.example.net'));
  check('links: a link labelled "Portfolio" in the header is "Your site"; one labelled "Website" under a project is not', !failC && rC.linkPlaces.find(x => /tidewatch/.test(x.url))?.place === 'projects', failC || JSON.stringify(rC.linkPlaces));
  // (d) no place known (old profiles, a pasted list): a project's page is never the site; a bare github.io root may be
  const failD = both(['https://asha-example.github.io/SomeProject', 'https://play.google.com/store/apps/details?id=example.tide', 'https://tide.vercel.app/demo', 'https://github.com/asha-example'], s => s.portfolio === '' && s.github === 'https://github.com/asha-example' && s.other.length === 3);
  const failD2 = both(['https://asha-example.github.io/SomeProject', 'https://asha-example.github.io'], s => s.portfolio === 'https://asha-example.github.io' && s.other.length === 1);
  check('links: with no place given, a project page is not "Your site", a bare github.io address can be', !failD && !failD2, failD || failD2);
  // no silent cap: a résumé with nine links keeps all nine (the old reader kept six)
  const many = parseResume(['Asha Example', `asha@example.com | github.com/asha-example | ${Array.from({ length: 8 }, (_, i) => `https://p${i}.example.net`).join(' | ')}`].join('\n'));
  check('links: every link found is kept, not just the first six', many.links.length === 9, String(many.links.length));
  check('links: LinkedIn\'s tracking is still taken off its profile link', parseResume('Asha Example\nlinkedin.com/in/asha-example?lipi=abc123&licu=x | asha@example.com').links[0] === 'https://www.linkedin.com/in/asha-example');
}

// Phone alerts per profile: a match goes to the channel of the profile whose view matched, with that profile's
// token and quiet hours. Nothing is really sent: the function that would send is replaced for the test.
{
  const { sendAlerts } = await import('../src/notify.mjs');
  const real = globalThis.fetch; const sent = [];
  globalThis.fetch = async (url, o) => { sent.push({ url: String(url), auth: o.headers.Authorization || '', topic: JSON.parse(o.body).topic }); return { ok: true, text: async () => '' }; };
  try {
    const job = { id: 'j1', title: 'Backend Engineer', company: 'Northwind Cloud', url: 'https://example.com/j1', skills: [], location: 'Remote' };
    const mine = { ntfyServer: 'https://ntfy.example', ntfyTopic: 'sam-topic', ntfyToken: 'tok-sam', quietHours: '' };
    const theirs = { ntfyServer: 'https://push.example', ntfyTopic: 'alex-topic', ntfyToken: '', quietHours: '' };
    const none = { ntfyServer: 'https://ntfy.sh', ntfyTopic: '', ntfyToken: '', quietHours: '' };
    const asleep = { ntfyServer: 'https://push.example', ntfyTopic: 'night-topic', ntfyToken: '', quietHours: '00:00-24:00' };
    const r = await sendAlerts(mine, [{ job, sets: [{ name: 'Backend', channel: '', own: mine }, { name: 'Backend (Alex)', channel: '', own: theirs }, { name: 'New (Kit)', channel: '', own: none }, { name: 'Quiet (Noor)', channel: '', own: asleep }, { name: 'Friend (Noor)', channel: 'friend-topic', own: asleep }] }]);
    const to = t => sent.find(s => s.topic === t);
    check('alerts: each profile’s match goes to its own server and topic, with its own token', r.sent === 3 && to('sam-topic')?.url === 'https://ntfy.example' && to('sam-topic').auth === 'Bearer tok-sam' && to('alex-topic')?.url === 'https://push.example' && to('alex-topic').auth === '', JSON.stringify(sent));
    check('alerts: a profile with no topic sends nothing, and quiet hours hold back only that profile’s own channel', !sent.some(s => s.url === 'https://ntfy.sh') && !to('night-topic') && !!to('friend-topic'), JSON.stringify(sent.map(s => s.topic)));
  } finally { globalThis.fetch = real; }
}

// How loud each push is: ntfy's own five-step scale (min 1 to max 5, decided 2026-12-11), per kind of
// role, a view's own choice over that, old values moved over; "Open in Lookout" only on the profile's own channel
// while Other devices is on, never with the device key; every push has its buttons.
// Nothing is really sent: fetch is replaced for the test.
{
  const { sendAlerts, testPush, priorityFor, cleanLoudness, DEFAULT_LOUDNESS, LOUD_LEVELS, upgradeLoud, loudLevel } = await import('../src/notify.mjs');
  const real = globalThis.fetch; let sent = [];
  globalThis.fetch = async (url, o) => { sent.push({ url: String(url), raw: o.body, ...JSON.parse(o.body) }); return { ok: true, text: async () => '' }; };
  const key = 'DEVICEKEY-made-up-7f3k2q9x';
  const own = (loudness = {}) => ({ ntfyServer: 'https://ntfy.example', ntfyTopic: 'sam-topic', ntfyToken: '', quietHours: '', deviceKey: key, appUrl: 'http://127.0.0.1:8787', loudness: cleanLoudness(loudness) });
  const job = (o = {}) => ({ id: `j-${Math.random().toString(36).slice(2, 8)}`, title: 'Backend Engineer', company: 'Northwind Cloud', url: 'https://example.com/j', skills: [], ...o });
  const one = async (j, set, o, opts) => { sent = []; await sendAlerts(o, [{ job: j, sets: [{ name: 'V', channel: '', own: o, ...set }] }], opts); return sent[0]; };
  const PH = 'http://192.168.1.20:8787';
  try {
    check('loudness: five steps in ntfy\'s own terms, min 1 to max 5, and every kind is Default until the person chooses', JSON.stringify(Object.entries(LOUD_LEVELS)) === JSON.stringify([['min', 1], ['low', 2], ['default', 3], ['high', 4], ['max', 5]]) && Object.values(DEFAULT_LOUDNESS).every(v => v === 'default') && Object.keys(DEFAULT_LOUDNESS).join() === 'fit,funded,intern,other,digest' /* R-4.8-08: 'apply' is 'fit' */ && priorityFor(job(), {}, {}) === 3);
    check('loudness: the old three steps move over: Silent to Low, Short buzz to Default, Long buzz to High (settings and a view\'s own)', upgradeLoud('silent') === 'low' && upgradeLoud('short') === 'default' && upgradeLoud('long') === 'high' && JSON.stringify(cleanLoudness({ apply: 'long', funded: 'silent', intern: 'short', other: 'max', digest: 'min' })) === JSON.stringify({ fit: 'high', funded: 'low', intern: 'default', other: 'max', digest: 'min' }) /* the stored 'apply' moves to 'fit' (R-4.8-08) */ && loudLevel('long') === 'high' && loudLevel('constructor') === '' && priorityFor(job(), { loud: 'silent' }, {}) === 2);
    const L = { apply: 'max', funded: 'min', intern: 'default', other: 'low', digest: 'high' };
    check('loudness: the priority is chosen per kind', priorityFor(job(), {}, { loudness: L }) === 2 && priorityFor(job({ level: 'Intern' }), {}, { loudness: L }) === 3 && priorityFor(job(), { fit: true }, { loudness: L }) === 5 && priorityFor(job({ funded: true }), {}, { loudness: L }) === 1);
    check('loudness: a role of several kinds gets the loudest of them', priorityFor(job({ funded: true, level: 'Intern' }), {}, { loudness: L }) === 3 && priorityFor(job({ funded: true, level: 'Intern' }), { fit: true }, { loudness: L }) === 5);
    check('loudness: a view’s own choice beats the kinds', priorityFor(job({ funded: true }), { loud: 'high' }, { loudness: L }) === 4 && priorityFor(job({ level: 'Intern' }), { loud: 'min' }, { loudness: { intern: 'max' } }) === 1 && priorityFor(job(), { loud: 'bogus' }, { loudness: L }) === 2);
    check('loudness: odd values fall back to Default, and a partial change keeps the rest', cleanLoudness({ other: 'loudest', funded: 'constructor' }).other === 'default' && cleanLoudness({ funded: 'constructor' }).funded === 'default' && cleanLoudness({ intern: 'high' }, L).funded === 'min' && cleanLoudness({ intern: 'high' }, L).intern === 'high');
    // what is really put in the push
    const low = await one(job(), {}, own({ other: 'min' }));
    check('loudness: Min sends priority 1', low?.priority === 1, JSON.stringify(low?.priority));
    const max = await one(job({ funded: true, level: 'Intern' }), {}, own({ funded: 'max', intern: 'high' }));
    check('loudness: Max sends priority 5 (the full scale)', max?.priority === 5, JSON.stringify(max?.priority));
    const view = await one(job({ funded: true }), { loud: 'low' }, own({ funded: 'max' }));
    check('loudness: a push sent because of a view uses the view’s loudness', view?.priority === 2, JSON.stringify(view?.priority));
    sent = []; const o5 = own({ digest: 'high' });
    await sendAlerts(o5, Array.from({ length: 6 }, (_, i) => ({ job: job({ funded: true, level: 'Intern', url: `https://example.com/j${i}` }), sets: [{ name: 'V', channel: '', own: o5 }] })), { phoneUrl: PH });
    check('loudness: the several-roles alert uses its own choice', sent.length === 1 && sent[0].priority === 4 && /6 new/.test(sent[0].title), JSON.stringify(sent.map(s => [s.title, s.priority])));
    // (changed for R-4.8-09: a push for several roles has one button, Open in Lookout, where the phone can reach Lookout)
    check('the several-roles alert opens Lookout on the phone while Other devices is on, with one button, Open in Lookout', sent[0].click === PH && JSON.stringify(sent[0].actions.map(a => [a.label, a.url])) === JSON.stringify([['Open in Lookout', PH]]), JSON.stringify(sent[0].actions));
    const digestRaw = sent[0].raw;
    sent = []; await sendAlerts(o5, Array.from({ length: 6 }, (_, i) => ({ job: job({ url: `https://example.com/k${i}` }), sets: [{ name: 'V', channel: 'friend-topic', own: o5 }] })), { phoneUrl: PH });
    check('...on a friend\'s channel it has Open first listing only', JSON.stringify(sent[0].actions.map(a => a.label)) === '["Open first listing"]' && !sent[0].raw.includes(PH), JSON.stringify(sent[0].actions));
    const all = [];
    for (const lv of [{}, { other: 'min' }, { funded: 'max', intern: 'low', apply: 'high', other: 'max' }]) for (const o of [{}, { funded: true }, { level: 'Intern' }, { funded: true, level: 'Intern' }]) for (const s of [{}, { aiApply: true }, { loud: 'high' }]) all.push((await one(job(o), s, own(lv), { phoneUrl: PH }))?.priority);
    check('loudness: only the five steps are ever sent, and each of 1 to 5 can be', all.length === 36 && all.every(p => [1, 2, 3, 4, 5].includes(p)) && [1, 3, 4, 5].every(p => all.includes(p)), JSON.stringify([...new Set(all)]));
    // Open in Lookout
    const on = await one(job({ id: 'role/1 a', emails: ['jobs@example.com'] }), {}, own(), { phoneUrl: PH });
    check('Open in Lookout: on the profile’s own channel while Other devices is on, after Open listing, at most three buttons', on.actions.length === 3 && on.actions[0].label === 'Open listing' && on.actions[2].label === 'Open in Lookout' && on.actions[2].url === 'http://192.168.1.20:8787/#job:role%2F1%20a', JSON.stringify(on.actions));
    const off = await one(job(), {}, own());
    check('Open in Lookout: not there while Other devices is off', !off.actions.some(a => a.label === 'Open in Lookout'), JSON.stringify(off.actions));
    const friend = await one(job(), { channel: 'friend-topic' }, own(), { phoneUrl: PH });
    check('Open in Lookout: never on a friend’s channel', friend.topic === 'friend-topic' && !friend.actions.some(a => a.label === 'Open in Lookout'), JSON.stringify(friend.actions));
    // tests: one per step, old names too, and the device key nowhere in anything sent
    sent = []; for (const lv of ['min', 'low', 'default', 'high', 'max', 'long', 'loudest']) await testPush(own(), '', '', lv); await testPush(own(), '', 'View');
    check('test pushes: a test at each step sends that step (Min 1 to Max 5; an old name its new step), anything else the plain test at Default', sent.map(s => s.priority).join() === '1,2,3,4,5,4,3,3' && sent[0].title === 'Lookout: a test at Min' && sent[4].title === 'Lookout: a test at Max' && /set in the ntfy app on your phone/.test(sent[4].message) && sent[6].title === 'Lookout is connected', JSON.stringify(sent.map(s => [s.title, s.priority])));
    { // a tap never opens an address on this computer: a phone cannot use 127.0.0.1
      const local = [...sent]; const o6 = own();
      sent = []; await sendAlerts(o6, Array.from({ length: 6 }, () => ({ job: job(), sets: [{ name: 'V', channel: '', own: o6 }] })));
      local.push(...sent); sent = []; await testPush(own(), '', '', 'default', { phoneUrl: PH }); await testPush(own(), 'friend-topic', '', 'high', { phoneUrl: PH });
      check('taps: with Other devices off no push links to this computer; with it on, a test push opens Lookout on the phone and has an Open in Lookout button (not on a friend\'s channel)', local.length === 9 && local.every(s => !s.click && !s.actions.some(a => a.label === 'Open in Lookout')) && sent[0].click === PH && JSON.stringify(sent[0].actions.map(a => [a.label, a.url])) === JSON.stringify([['Open in Lookout', PH]]) && !sent[1].click && sent[1].actions.length === 0, JSON.stringify([...local, ...sent].map(s => [s.click, s.actions])));
    }
    sent = []; for (const p of [{}, { funded: true }]) await one(job(p), {}, own(), { phoneUrl: PH });
    const everything = [...all.map(String), on.raw, off.raw, friend.raw, view.raw, max.raw, low.raw, digestRaw, ...sent.map(s => s.raw)].join('\n');
    check('the device key never appears in any push', !everything.includes(key) && !/key=/.test(everything) && /Open in Lookout/.test(everything));
  } finally { globalThis.fetch = real; }
}

// Founders named on a company's own pages (made-up pages): who is found, who is not, and who gets the caution mark
{
  const { foundersFromPages } = await import('../src/contacts.mjs');
  const one = (html, url = 'https://acme.example/team', co = 'Acme') => foundersFromPages([{ url, html }], co);
  const grid = one('<div><h3>Jane Doe</h3><p>Co-founder &amp; CEO</p></div><div><h3>John Smith</h3><p>Engineer</p></div><div><h3>Ravi Kumar</h3><p>Co-Founder, CTO</p></div>');
  check('a team grid gives the founders and not the engineer', grid.map(f => f.name).join() === 'Jane Doe,Ravi Kumar', grid.map(f => `${f.name} (${f.role})`).join(', '));
  check('...each with the page it was read from', grid.every(f => f.sources.length === 1 && f.sources[0].url === 'https://acme.example/team'));
  check('...and a caution mark, since one line of text can be misread', grid.every(f => f.caution === true));
  const flat = one('<span>Jane Doe</span> <span>Co-founder</span> <span>John Smith</span> <span>Engineer</span>');
  check('a run of names and titles on one line is left alone, not guessed at', flat.length === 0, flat.map(f => f.name).join());
  // the shapes that fooled the first version on real sites: customers quoted in testimonials, and investors
  const others = one(['Yasser Elsaid, Founder and CEO, Chatbase', 'Vlad Matsiiako Co-founder of Infisical', 'Nasr Mohamed, Co-founder, Steel.dev', 'Kent Dodds Founder of EpicWeb.dev'].map(l => `<p>${l}</p>`).join('')
    + ['Charlie Cheever|Co-founder @ Expo', 'Clem Delangue|Co-founder and CEO at Hugging Face', 'Daniel Moretti|Co-Founder &amp; CTO at Mappa'].map(l => `<div><h3>${l.split('|')[0]}</h3><p>${l.split('|')[1]}</p></div>`).join(''), 'https://acme.example/about');
  check('a founder of some other company (a testimonial, an investor) is not taken for this company’s', others.length === 0, others.map(f => f.name).join());
  const own = one('<p>Jane Doe, Co-founder of Acme</p><div><h3>Ravi Kumar</h3><p>Co-founder and Chairman</p></div>', 'https://acme.example/about');
  check('...but "Co-founder of" this company, and a title with a second office, are', own.map(f => f.name).sort().join() === 'Jane Doe,Ravi Kumar', own.map(f => `${f.name} (${f.role})`).join(', '));
  const homeT = foundersFromPages([{ url: 'https://acme.example/', html: '<div><h3>Sam Carter</h3><p>Co-founder</p></div><p>Acme was founded by Jane Doe.</p>' }], 'Acme');
  check('on the home page only a "founded by" sentence is read', homeT.map(f => f.name).join() === 'Jane Doe', homeT.map(f => f.name).join());
  const two = foundersFromPages([{ url: 'https://acme.example/', html: '<p>Acme was founded in 2021 by Jane Doe and Ravi Kumar.</p>' }, { url: 'https://acme.example/about', html: '<p>Jane Doe, Founder</p>' }], 'Acme');
  check('a name on two pages loses the mark; a name on one keeps it', two.find(f => f.name === 'Jane Doe')?.caution === false && two.find(f => f.name === 'Ravi Kumar')?.caution === true && two[0].name === 'Jane Doe');
  const ld = one('<script type="application/ld+json">{"@type":"Organization","founder":[{"@type":"Person","name":"Mei Tanaka","jobTitle":"CEO","sameAs":["https://www.linkedin.com/in/mei"]}]}</script>', 'https://acme.example/');
  check('a founder the company states in structured data has no mark', ld.length === 1 && ld[0].name === 'Mei Tanaka' && ld[0].caution === false && /structured data/.test(ld[0].sources[0].label) && /linkedin/.test(ld[0].linkedin));
  const junk = one('<h2>Our Founder Story</h2><p>Founder Friendly Capital backed us. Meet Our Founders. Founder Mode. Acme Labs, Founder of things.</p><p>CEO John Smith</p>', 'https://acme.example/about', 'Acme Labs');
  check('headings, fund names and the company’s own name are not taken for founders', junk.length === 0, junk.map(f => f.name).join());
  check('a careers page is not read for founders', one('<p>Jane Doe, Founder</p>', 'https://acme.example/careers').length === 0);
  const hostile = one('<p>Jane Doe, Founder</p><script type="application/ld+json">{"founder":{"name":"__proto__ Polluted","constructor":{"prototype":{"x":1}}}}</script>');
  check('odd keys in a page’s data change nothing', ({}).x === undefined && hostile.some(f => f.name === 'Jane Doe'));
}

// The prompt for the person's own AI, the recipient rule and the "Any reply?" rule
{
  const { outreachPrompt, recipient, awaitingReply, REPLY_AFTER_DAYS } = await import('../public/outreach.mjs');
  const sure = { name: 'Jane Doe', role: 'Co-founder', caution: false }, maybe = { name: 'Maybe Person', role: 'Founder', caution: true };
  check('an email is addressed to a founder with no caution mark', recipient({ founders: [maybe, sure] })?.name === 'Jane Doe');
  check('...and to nobody by name when every name is uncertain', recipient({ founders: [maybe] }) === null && recipient(null) === null);
  const job = { title: 'Backend Engineer', company: 'Acme', location: 'Remote', skills: ['Python', 'SQL', 'Go'], description: 'Build services.\nShip often.', funding: { label: '$4M Seed', at: new Date(Date.now() - 5 * 864e5).toISOString() } };
  const profile = { name: 'Test Person', email: 'private@person.example', phone: '+1 555 0100', headline: 'CS undergraduate', pitch: 'I build APIs.', skills: ['Python', 'SQL', 'Rust'], experience: ['Intern, Example Co (2025)'], projects: ['Demo API (2026)'], education: ['B.Tech, Example University'], portfolio: 'person.example' };
  const p = outreachPrompt({ job, profile, contacts: { founders: [maybe, sure] }, have: ['Python', 'SQL'] });
  check('the prompt carries the role, the company and the named founder', /Backend Engineer/.test(p) && /Company: Acme/.test(p) && /Name: Jane Doe \(Co-founder\)/.test(p));
  check('...the person’s own facts', /Test Person/.test(p) && /I build APIs\./.test(p) && /Skills I have that the posting names: Python, SQL/.test(p) && /My other skills: Rust/.test(p) && /Intern, Example Co/.test(p) && /Demo API/.test(p) && /person\.example/.test(p));
  check('...the funding news with its age, and the posting', /\$4M Seed, reported 5 days ago/.test(p) && /Build services\./.test(p));
  check('...and tells the AI to invent nothing', /Use only the facts below/.test(p) && /Do not invent/.test(p) && /square brackets/.test(p));
  check('the prompt leaves out the email address and phone number', !/private@person\.example/.test(p) && !/555 0100/.test(p));
  const q = outreachPrompt({ job, profile, contacts: { founders: [maybe] }, have: [] });
  check('with only an uncertain name, it says to address the team and not to use that name', /No confirmed name\. Address it to the Acme team\./.test(q) && /not confirmed, so do not use it: Maybe Person/.test(q) && !/^Name: Maybe Person/m.test(q));
  const fu = outreachPrompt({ job, profile, contacts: null, have: ['Python'], followUp: true, daysSince: 9 });
  check('the follow-up prompt says how long ago and stays short', /follow-up email/.test(fu) && /9 days ago/.test(fu) && /Under 70 words/.test(fu) && !/From the posting/.test(fu));
  const now = Date.now(); const ago = d => new Date(now - d * 864e5).toISOString();
  check('"Any reply?" waits a week', REPLY_AFTER_DAYS === 7 && !awaitingReply({ status: 'contacted', at: ago(6) }, now) && awaitingReply({ status: 'contacted', at: ago(8) }, now) && awaitingReply({ status: 'applied', at: ago(8) }, now));
  check('...is not asked of saved or interviewing roles', !awaitingReply({ status: 'saved', at: ago(30) }, now) && !awaitingReply({ status: 'interview', at: ago(30) }, now));
  check('...stops once a reply is recorded', !awaitingReply({ status: 'contacted', at: ago(30), replied: ago(1) }, now));
  check('..."not yet" waits another week before asking again', !awaitingReply({ status: 'contacted', at: ago(30), askedAt: ago(2) }, now) && awaitingReply({ status: 'contacted', at: ago(30), askedAt: ago(8) }, now));
}

// The fit engine and alerts (src/fit.mjs), on made-up roles: nothing is sent anywhere. Since the approved rule book
// (2026-12-11) Lookout's rules give every role its outcome, no AI judges roles, and the fit profile is built by rules.
{
  const { makeAi, geminiProvider, AiError } = await import('../src/ai.mjs');
  const { FitEngine, rulesFit, decideAlerts, editFit, migrateFit, fitHash, profileFacts, DEFAULT_LIMITS } = await import('../src/fit.mjs');
  const { enrich } = await import('../src/enrich.mjs');
  const now = Date.now(); let n = 0;
  const role = r => { const e = enrich({ source: 'ats', url: `https://jobs.example/fit/${++n}`, ...r }); return { ...e, id: `job-${n}`, postedAt: new Date(now - 10 * 6e4).toISOString(), precision: 'minute', firstSeen: new Date(now).toISOString(), sources: [{ source: 'ats' }] }; };
  const pad = ' You will join a small team, ship features each week, review code with others, write tests, and talk to the people who use what you build. We value clear writing and care for users.';
  const senior12 = role({ title: 'Senior Backend Engineer', company: 'Bramblecode', location: 'Bengaluru, India', description: 'We need 12+ years of experience building distributed systems in Python and Go.' + pad });
  const intern = role({ title: 'Software Engineering Intern', company: 'Quillfeather Labs', location: 'Bengaluru, India', description: 'An internship for students. You will write Python and SQL and use Docker. No prior experience needed.' + pad });
  const backend = role({ title: 'Backend Developer', company: 'Orbitfold', location: 'Pune, India', description: '0-1 years of experience. Python, SQL, Docker, React.' + pad });
  const cleared = role({ title: 'Data Engineer', company: 'Marlowe Data', location: 'Bengaluru, India', description: '1+ years of experience with Python and SQL. Security clearance required. US citizens only.' + pad });
  const oneToThree = role({ title: 'Developer', company: 'Lumen Harbor', location: 'Pune, India', description: 'We ask for 1 to 3 years of experience with Python.' + pad });
  const threePlus = role({ title: 'Developer', company: 'Pebblejar AI', location: 'Pune, India', description: '3+ years of experience required. Python and SQL.' + pad });
  const director = role({ title: 'Director of Engineering', company: 'Saffron Stack', location: 'Pune, India', description: 'Lead teams. Python.' + pad });
  const phd = role({ title: 'Research Scientist', company: 'Northwind Cloud', location: 'Pune, India', description: 'PhD required in machine learning. Python.' + pad });
  const usRole = role({ title: 'Junior Developer', company: 'Faraway Inc', location: 'Seattle, WA', description: 'Junior role, 0-1 years of experience. Python and SQL.' + pad });
  const remoteRole = role({ title: 'Junior Developer', company: 'Anywhere Co', location: 'Remote', description: 'Junior role, 0-1 years. Python and SQL.' + pad });
  const closedRole = { ...role({ title: 'Junior Developer', company: 'Gone Example', location: 'Pune, India', description: 'Python.' }), closedAt: new Date(now).toISOString() };
  const doubtful = { ...role({ title: 'Talent Pool: Engineers', company: 'Pool Example', location: 'Pune, India', description: 'Python.' }), doubt: { level: 'strong', reasons: ['a talent pool'] } };
  // a fresher (graduated 2026, so not a student in December 2026) living in India, whose profile carries contact details
  let profile = { name: 'Sam Example', email: 'sam@example.com', phone: '+1 555 010 0199', headline: 'Computer science graduate · sam@example.com', skills: ['Python', 'SQL', 'Docker', 'React'],
    education: ['B.Tech Computer Science, Example Institute of Technology, 2022 – 2026'], experience: ['Software Engineering Intern, Northwind Cloud (Jun 2025 – Aug 2025), reach me at sam@example.com'],
    projects: ['LogPulse: a log aggregator in Go, https://github.com/sam-example/logpulse'], yearsExp: 0, degree: 'Bachelor', gradYear: 2026, country: 'India', github: 'https://github.com/sam-example', links: ['github.com/sam-example'] };
  const entry = { id: 'p1', label: 'Sam' }; const own = { smartAlerts: true };
  const state = { jobs: [], fitCounts: {} };
  const profiles = () => [{ id: 'p1', label: 'Sam', profile, own, entry, open: true }];
  const engine = new FitEngine({ state, profiles });
  const P = () => profiles()[0]; const o = j => engine.judgeNow(P(), j);

  const rf = rulesFit(profile, now);
  // (changed 2026-12-13 by the owner: a role that states more years than the person has is set aside by default, so 0 years above)
  check('fit profile: the defaults are the approved ones: 0 years above, no hidden titles, remote wanted, the three new switches off, no Hide / Let AI decide, must-haves or deal-breakers',
    rf.yearsAbove === 0 &&rf.hideTitles.length === 0 && rf.alwaysRemote === true && rf.showAbroad === false && rf.internsAnyway === false && rf.hideUnpaid === false && !('seniorTitles' in rf) && !('internships' in rf) && !('mustHaves' in rf) && !('dealBreakers' in rf) && rf.yearsHave === 0, JSON.stringify(rf));
  engine.rebuild('p1');
  // (changed with build step 14, R-4.4-07: kinds of work are now read by rules from the profile, each with its evidence;
  // kinds to avoid are still never inferred)
  check('fit profile: built by fixed rules only (R-4.7-08): kinds of work read by rules with their evidence, none to avoid, the limits at their defaults, no must-haves or deal-breakers',
    entry.fit?.builtWith === 'rules' && entry.fit.roleKinds.length > 0 && entry.fit.roleKinds.every(k => entry.fit.why?.[k]) && entry.fit.avoidKinds.length === 0 && !('mustHaves' in entry.fit) && !('dealBreakers' in entry.fit) && Object.keys(DEFAULT_LIMITS).every(k => entry.fit.source[k] === 'default') && Object.values(entry.fit.source).every(v => v !== 'ai'), JSON.stringify(entry.fit));
  await engine.run([senior12, intern, backend, cleared, closedRole, doubtful, usRole]);
  check('engine: the rules decide every role; the engine has no AI to ask and nothing waits (R-4.7-08)', !('ai' in engine) && !engine.waitingFor && !engine.prune && !engine.offline && !('fitVerdicts' in state));
  const day = Object.values(state.fitCounts)[0]?.p1;
  check('engine: each day counts what each rule set aside as the roles arrived', day?.seen === 7 && day.rules.years === 1 && day.rules.citizen === 1 && day.rules.closed === 1 && day.rules.doubt === 1 && day.rules.place === 1 && day.passed === 2, JSON.stringify(day));
  check('outcome: a 12-year role is set aside for a fresher, with the posting\'s words', o(senior12).o === 'aside' && o(senior12).rule === 'years' && /Asks for at least 12 years: “We need 12\+ years/.test(o(senior12).why), o(senior12).why);
  check('outcome: an internship and an entry role in India fit', o(intern).o === 'fit' && o(backend).o === 'fit', JSON.stringify([o(intern).o, o(intern).open, o(backend).o, o(backend).open]));
  check('outcome: a clearance and US-citizens-only role is set aside without any deal-breaker typed (R-4.5-06, D19)', o(cleared).o === 'aside' && o(cleared).rule === 'citizen' && /names no citizenship/.test(o(cleared).why), o(cleared).why);
  check('outcome: a director title with no years is set aside under 5 years of work (R-4.5-11), and a stated PhD requirement too (R-4.5-09)', o(director).rule === 'senior' && o(phd).rule === 'degree', `${o(director).rule} ${o(phd).rule}`);
  check('outcome: taken down and may-not-be-real roles are not open, counted apart from the person\'s set-asides (R-4.5-02)', o(closedRole).o === 'closed' && o(closedRole).rule === 'closed' && o(doubtful).o === 'closed' && o(doubtful).rule === 'doubt');
  check('outcome: a role in the US is set aside for a person in India, labelled "Outside India" (R-4.5-04)', o(usRole).o === 'aside' && o(usRole).rule === 'place' && o(usRole).outside === 'Outside India' && /You may work in India\./.test(o(usRole).why), o(usRole).why);
  check('outcome: a bare "Remote" with no countries is a close call naming the open fact', o(remoteRole).o === 'close' && o(remoteRole).open[0].line === 'Remote; the posting does not say from which countries.', JSON.stringify(o(remoteRole).open));
  const words = JSON.stringify([senior12, intern, backend, cleared, director, phd, usRole, remoteRole].map(o));
  check('no verdict word and no number anywhere in an outcome: no "Not judged yet", "apply", "Strong match", score or percent', !/Not judged|"verdict"|Strong match|"score"|"pct"|%/.test(words), words.match(/Not judged|verdict|Strong match|score|pct|%/)?.[0]);
  // the person's limits change the outcome (D24: the years number stays editable and shifts the table)
  // (changed 2026-12-13 by the owner: a role that states more years than the person has is not shown by default; the
  // person's own "years above" turns gaps up to it into a close call)
  check('years: with the default of 0 years above, a gap of 1 and a gap of 3 are both set aside, without a "years above" clause', o(oneToThree).rule === 'years' && /^Asks for at least 1 years?\b/.test(o(oneToThree).why) && /You have 0 years\.$/.test(o(oneToThree).why) && !/above yours/.test(o(oneToThree).why) && o(threePlus).rule === 'years', `${o(oneToThree).why} | ${o(threePlus).why}`);
  entry.fit = editFit(entry.fit, { set: { yearsAbove: 2 } }).fit;
  check('years: with 2 years above, a gap of 1 is a close call with the check line; a gap of 3 is set aside naming the 2', o(oneToThree).o === 'close' && /^Asks for more experience than you have: 1\+ years/.test(o(oneToThree).open[0].line) && /You have 0 years\.$/.test(o(oneToThree).open[0].line)
    && o(threePlus).rule === 'years' && /, and you set aside roles asking more than 2 years above yours\.$/.test(o(threePlus).why), `${JSON.stringify(o(oneToThree).open)} | ${o(threePlus).why}`);
  entry.fit = editFit(entry.fit, { set: { yearsAbove: 3 } }).fit;
  check('years: with 3 years above, a gap of exactly 3 is a close call with a check line', o(threePlus).o === 'close' && /^Asks for more experience than you have: 3\+ years/.test(o(threePlus).open[0].line) && /You have 0 years\.$/.test(o(threePlus).open[0].line), JSON.stringify(o(threePlus).open));
  entry.fit = editFit(entry.fit, { set: { yearsAbove: 2, yearsHave: 1 } }).fit;
  check('years: "Years of experience I have" changes the outcome (1 year: a gap of 2 is a close call)', o(threePlus).o === 'close', JSON.stringify(o(threePlus)));
  entry.fit = editFit(entry.fit, { set: { yearsHave: 0, hideTitles: ['Developer'] } }).fit;
  check('titles you always hide: a whole word in the title sets it aside, saying so (R-4.5-13)', o(oneToThree).rule === 'title' && /a title you always hide/.test(o(oneToThree).why));
  entry.fit = editFit(entry.fit, { set: { hideTitles: [], avoidKinds: [backend.specialty] } }).fit;
  check('kinds: a kind the person removed sets its roles aside (R-4.6-07); one of their kinds is marked theirs', o(backend).rule === 'kind' && /you removed this kind/.test(o(backend).why) && editFit(entry.fit, { set: { avoidKinds: [] } }).fit && true, o(backend).why);
  entry.fit = editFit(entry.fit, { set: { avoidKinds: [], roleKinds: [intern.specialty] } }).fit;
  check('kinds: a role of one of the person\'s kinds is marked as theirs, for order only', o(intern).mine === true && o(intern).o === 'fit' && o(backend).mine === false && o(backend).o === 'fit');
  const bad = editFit(entry.fit, { set: { level: 'wizard', yearsAbove: -3, showAbroad: 'maybe' } });
  check('fit profile: an edit that is not a valid value is refused', bad.errors.length === 3, bad.errors.join(' | '));
  const bad2 = editFit(entry.fit, { set: { seniorTitles: 'hide', mustHaves: ['x'] } });
  check('fit profile: the removed fields can no longer be set', bad2.errors.length === 2 && bad2.errors.every(e => /unknown field/.test(e)));
  // a changed profile: the person's facts change with it
  profile = { ...profile, country: 'United States' }; engine.ensureFit(P());
  check('a changed country changes the outcome at once (the US role now fits; the India one is outside)', o(usRole).o === 'fit' && o(backend).outside === 'Outside United States', JSON.stringify([o(usRole).o, o(backend).outside]));
  profile = { ...profile, country: 'India' }; engine.ensureFit(P());

  // migrating a fit profile saved before the rule book (every existing user's)
  const oldFit = { level: 'fresher', maxYears: 2, roleKinds: [], avoidKinds: ['Sales'], fields: [], places: ['Pune'], workModes: [], mustHaves: ['Python'], dealBreakers: [{ text: 'On-site only', rule: 'on-site' }], summary: 'Old.', source: { level: 'rules', maxYears: 'you', places: 'you', roleKinds: 'rules', avoidKinds: 'ai', fields: 'rules', workModes: 'rules', mustHaves: 'rules', dealBreakers: 'you', summary: 'rules' }, auto: { level: 'fresher', maxYears: 1 }, autoBy: 'rules', builtWith: 'rules', builtFrom: 'x', hash: 'old' };
  const moved = migrateFit(oldFit, { yearsExp: 0 });
  check('migration (2.5 shape): a ceiling you set becomes years above yours; your places are kept; deal-breakers, must-haves and an AI\'s avoided kinds go; the new switches start off',
    moved && oldFit.yearsAbove === 2 && oldFit.source.yearsAbove === 'you' && oldFit.places.join() === 'Pune' && !('dealBreakers' in oldFit) && !('mustHaves' in oldFit) && oldFit.avoidKinds.length === 0 && oldFit.hideTitles.length === 0 && oldFit.showAbroad === false && oldFit.hash === fitHash(oldFit) && !migrateFit(oldFit, {}), JSON.stringify(oldFit));
  const was = { level: 'fresher', yearsHave: 0, yearsAbove: 3, hideTitles: ['Director', 'VP', 'Head of', 'Principal'], seniorTitles: 'ai', internships: 'ai', alwaysRemote: true, roleKinds: [], avoidKinds: [], fields: [], places: [], workModes: [], mustHaves: [], dealBreakers: [], summary: 's', source: { yearsAbove: 'default', hideTitles: 'default', seniorTitles: 'default', internships: 'default', alwaysRemote: 'default' } };
  migrateFit(was, {});
  check('migration (defaults): 3 years above becomes the default of 0 (changed 2026-12-13), the four hidden titles go (the seniority table reads them), Hide / Let AI decide go', was.yearsAbove === 0 &&was.hideTitles.length === 0 && !('seniorTitles' in was) && !('internships' in was) && was.alwaysRemote === true, JSON.stringify(was));
  const mine = { ...structuredClone(was), v: undefined, yearsAbove: 5, hideTitles: ['Manager'], avoidKinds: ['QA / Testing'], alwaysRemote: false, source: { yearsAbove: 'you', hideTitles: 'you', avoidKinds: 'you', alwaysRemote: 'you' } };
  migrateFit(mine, {});
  check('migration (your edits): your years above, hidden titles, removed kinds and remote choice are kept', mine.yearsAbove === 5 && mine.hideTitles.join() === 'Manager' && mine.avoidKinds.join() === 'QA / Testing' && mine.alwaysRemote === false);

  // alerts: a Fit by the rules, in a country the person may work in (R-4.8-01, R-4.8-05); the bells as before
  const ctx = { tracking: {}, blocked: new Set() };
  const scope = (x = {}) => ({ id: 'p1', label: '', filterSets: [], ctx, own: { ntfyTopic: 'made-up' }, open: true, smart: true, ...x });
  const outcomeFor = (sc, v) => engine.judgeNow(P(), v); const personFor = () => engine.personFor(P());
  const jobsNow = [intern, backend, senior12, cleared, usRole, remoteRole];
  const sa = decideAlerts({ jobs: jobsNow, scopes: [scope()], outcomeFor, personFor });
  check('alerts: only the roles that fit are sent; set aside, outside the country and close calls are not', sa.map(x => x.job.id).sort().join() === [intern.id, backend.id].sort().join(), sa.map(x => x.job.title).join(', '));
  // (changed for R-4.8-09: the Why line says why it fits as facts, and the skills sentence is a line of its own)
  check('alerts: each says why as facts, with the skills sentence beside it, and is marked as a fit for its loudness', sa[0].sets[0].name === 'Fits your profile' && /^Fits your profile by Lookout's rules: an? [a-z -]+( in .+ work)?\.$/.test(sa[0].sets[0].why) && /^(?:You have \d+ of the \d+ skills it names|Names few skills|Skills not known)/.test(sa[0].sets[0].skills) && sa[0].sets[0].fit === true && !/\d+\/100|%|AI/.test(sa[0].sets[0].why), JSON.stringify(sa[0]?.sets[0]));
  profile = { ...profile, country: '' }; engine.ensureFit(P());
  check('alerts: with no country on the profile, Lookout\'s own alerts send nothing (R-4.8-05)', decideAlerts({ jobs: jobsNow, scopes: [scope()], outcomeFor, personFor }).length === 0);
  profile = { ...profile, country: 'India' }; engine.ensureFit(P());
  const bellsOn = [{ name: 'Nothing matches this', alert: true, filters: { q: 'zzzz-no-role' } }, { name: 'Everything', alert: true, filters: {}, channel: 'friend-topic' }];
  const ig = decideAlerts({ jobs: jobsNow, scopes: [scope({ filterSets: bellsOn })], outcomeFor, personFor });
  // (changed for R-4.8-01: "Only tell me about roles that fit my profile" is gone; a bell always sends, beside Lookout's own)
  check('alerts: the bells always send too, merged per role with Lookout\'s own reason; a bell that matches nothing adds nothing', ig.length === 2 && ig.every(x => x.sets.map(s => s.name).join() === 'Fits your profile,Everything' && x.sets[1].channel === 'friend-topic' && x.sets[1].view === 'Everything'), JSON.stringify(ig.map(x => x.sets.map(s => [s.name, s.channel]))));
  const views = [{ name: 'Everything', alert: true, filters: {} }, { name: 'US roles', alert: true, filters: { countries: ['United States'] }, channel: 'friend-topic' }, { name: 'Quiet', alert: false, filters: {} }];
  const off = decideAlerts({ jobs: jobsNow, scopes: [scope({ filterSets: views })], outcomeFor, personFor }).map(x => [x.job.id, x.sets.map(s => s.name).join('+')]);
  const got = Object.fromEntries(off);
  // (changed for R-4.8-01: a Close call never pushes, from a bell either; it was sent by the "Everything" bell before)
  check('bells: a belled view sends its matches, but never a role a rule sets aside, and never a Close call (R-4.5-19, R-4.8-01)', got[intern.id] === 'Fits your profile+Everything' && got[backend.id] === 'Fits your profile+Everything' && !got[senior12.id] && !got[cleared.id] && !got[remoteRole.id], JSON.stringify(off));
  { // your rules in alerts (RULES.md 4.9): "alert me" at its loudness, with the rule's words; "never alert" for every kind of alert
    const Yr = await import('../public/yours.mjs'); const rl = (name, then, title) => Yr.checkRule({ name, if: [{ fact: 'title', op: 'any', value: [title] }], then }).rule;
    entry.yours = { also: [], never: [], rules: [rl('Loud', [{ do: 'alert', loud: 'max' }], usRole.title), rl('Hush', ['noalert'], backend.title)] };
    const s2 = decideAlerts({ jobs: jobsNow, scopes: [scope()], outcomeFor, personFor }); const by = Object.fromEntries(s2.map(x => [x.job.id, x.sets[0]]));
    check('alerts: a rule\'s "alert me" pushes at its loudness with its reason (even abroad); "never alert" holds', by[usRole.id]?.loud === 'max' && /Alerts at Max, by your rule ‘Loud’\./.test(by[usRole.id].why) && !by[backend.id] && !!by[intern.id], JSON.stringify(s2.map(x => [x.job.title, x.sets[0].name, x.sets[0].loud])));
    const b2 = decideAlerts({ jobs: jobsNow, scopes: [scope({ filterSets: views })], outcomeFor, personFor }).map(x => x.job.id);
    check('bells: "never alert" by your rule holds there too', !b2.includes(backend.id) && b2.includes(intern.id), JSON.stringify(b2));
    entry.yours = undefined; }
  check('bells: a view that names a place in its filters shows that place\'s roles (D3)', got[usRole.id] === 'US roles', JSON.stringify(off));
  const loudView = decideAlerts({ jobs: [intern], scopes: [scope({ filterSets: [{ name: 'All', alert: true, filters: {}, loud: 'high' }] })], outcomeFor, personFor });
  check('bells: a view\'s own loudness goes with its alerts', loudView.length === 1 && loudView[0].sets.find(s => s.view === 'All')?.loud === 'high' && loudView[0].sets.find(s => !s.view)?.loud === '');
  { // never: an agency or job-site copy, a blocked employer (also named by an agency copy), a role already saved, a role not surely computing work
    const ev = [{ name: 'Everything', alert: true, filters: {} }];
    const agency = { ...intern, id: 'agency-1', company: 'Jobgether' }, relayed = { ...intern, id: 'relay-1', company: 'Talentrelay', middleman: { employer: 'Quillfeather Labs' } };
    const unsure = { ...backend, id: 'unsure-1', cs: null };
    const n1 = decideAlerts({ jobs: [agency, relayed, intern, unsure], scopes: [scope({ filterSets: ev })], outcomeFor, personFor }).map(x => x.job.id);
    check('alerts never push an agency or job-site copy (R-4.3-08, R-4.8-04), nor a role not surely computing work, from Lookout or a bell', n1.join() === intern.id, JSON.stringify(n1));
    const F = await import('../public/filters.mjs');
    const blocked = { tracking: {}, blocked: new Set([F.normCo('Quillfeather Labs, Inc.')]) };
    const n2 = decideAlerts({ jobs: [intern, { ...intern, id: 'relay-2', company: 'Hirebridge', middleman: { employer: 'Quillfeather Labs' } }, backend], scopes: [scope({ ctx: blocked, filterSets: ev })], outcomeFor, personFor }).map(x => x.job.id);
    check('alerts never push a blocked company, by any spelling, nor an agency copy naming it (R-4.3-10)', n2.join() === backend.id, JSON.stringify(n2));
    const n3 = decideAlerts({ jobs: [intern, backend], scopes: [scope({ ctx: { tracking: { [intern.id]: { status: 'saved' } }, blocked: new Set() }, filterSets: ev })], outcomeFor, personFor }).map(x => x.job.id);
    check('alerts never push a role the person already saved, applied to or hid', n3.join() === backend.id, JSON.stringify(n3));
  }
  const all = JSON.stringify(profileFacts(profile));
  check('the profile facts an AI may ever be shown carry no email address, phone number or link', !all.includes('@') && !/555\D{0,3}010\D{0,3}0199/.test(all) && !/github\.com|sam-example/.test(all), all.match(/@|555.{0,6}0199|github\.com/)?.[0]);

  // the Gemini request itself, with a stand-in fetch handed to it (no request leaves the computer)
  const seen = [];
  const fakeFetch = async (url, init) => { seen.push({ url, init }); return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 3, thoughtsTokenCount: 2 } }), { status: 200 }); };
  const g = geminiProvider({ key: 'made-up-key-123', model: 'gemini-3.5-flash-lite', fetchImpl: fakeFetch });
  const gr = await g.generate({ system: 'S', user: 'U', schema: { type: 'object' } });
  const sent = seen[0]; const sentBody = JSON.parse(sent.init.body);
  check('Gemini: the key goes in a header, never in the address, and no redirect is followed', sent.url === 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent' && !sent.url.includes('made-up-key') && sent.init.headers['x-goog-api-key'] === 'made-up-key-123' && sent.init.redirect === 'error', sent.url);
  check('Gemini: the request asks for JSON in the given shape, and thinking tokens count as output', sentBody.generationConfig.responseMimeType === 'application/json' && sentBody.generationConfig.responseJsonSchema?.type === 'object' && sentBody.systemInstruction.parts[0].text === 'S' && sentBody.contents[0].parts[0].text === 'U' && gr.usage.input === 12 && gr.usage.output === 5);
  const g403 = geminiProvider({ key: 'made-up-key-123', fetchImpl: async () => new Response(JSON.stringify({ error: { code: 403, message: 'API key made-up-key-123 not valid' } }), { status: 403 }) });
  let e403 = null; try { await g403.generate({ system: 'S', user: 'U' }); } catch (e) { e403 = e; }
  check('Gemini: a refused key is reported without the key in the message', e403?.kind === 'auth' && !e403.message.includes('made-up-key-123'), e403?.message);
  const oldEnv = process.env.LOOKOUT_OFFLINE; process.env.LOOKOUT_OFFLINE = '1'; const before = seen.length; let eoff = null;
  try { await g.generate({ system: 'S', user: 'U' }); } catch (e) { eoff = e; } finally { if (oldEnv === undefined) delete process.env.LOOKOUT_OFFLINE; else process.env.LOOKOUT_OFFLINE = oldEnv; }
  check('Gemini: in test mode no request can be made, even with a key', eoff?.kind === 'offline' && seen.length === before && /Test mode/.test(eoff.message));
  let retried = 0; const flaky = makeAi({ config: () => ({ key: 'k', model: 'fake-1', budget: 10 }), ledger: { usage: {}, cache: {} }, provider: { async generate() { retried++; throw new AiError('rate', 'Gemini 429: slow down'); } }, offline: false, sleep: async () => { }, minGapMs: 0 });
  let erate = null; try { await flaky.ask({ system: 's', user: 'u' }); } catch (e) { erate = e; }
  check('Gemini: a 429 is retried with backoff a limited number of times, each try counted against the budget', erate?.kind === 'rate' && retried === 3 && flaky.today().calls === 3);
}

// A company's reputation (src/reputation.mjs), and Lookout starting the person's agent (src/runagent.mjs), on made-up
// answers and a stand-in agent program (tests/fake-agent.mjs). No real agent program is started and nothing leaves
// the computer: every fetch here is a stand-in handed over, and test mode is switched on where the code checks it.
{
  const R = await import('../src/reputation.mjs');
  const RA = await import('../src/runagent.mjs');
  const { makeAi, geminiProvider, AiError } = await import('../src/ai.mjs');
  const os = await import('node:os'); const path = await import('node:path'); const { fileURLToPath } = await import('node:url');
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const now = Date.parse('2026-12-10T12:00:00Z'); const day = n => new Date(now - n * 864e5).toISOString().slice(0, 10);
  const src = (n, extra = {}) => ({ name: 'Example Forum', url: `https://forum.example/t/${n}`, date: day(n), ...extra });
  const withOffline = async (on, fn) => { const old = process.env.LOOKOUT_OFFLINE; if (on) process.env.LOOKOUT_OFFLINE = '1'; else delete process.env.LOOKOUT_OFFLINE; try { return await fn(); } finally { if (old === undefined) delete process.env.LOOKOUT_OFFLINE; else process.env.LOOKOUT_OFFLINE = old; } };

  // the check every answer passes
  const v = R.validateReputation({
    good: [{ text: 'Kind <b>code reviews</b> &amp; quick <script>x</script>answers.', sources: [src(10), src(10), src(400)] }, { text: 'No source at all.', sources: [] },
      { text: 'A link that is not a web address.', sources: [{ name: 'x', url: 'javascript:alert(1)', date: day(5) }] }, { text: 'A source with no date.', sources: [{ name: 'x', url: 'https://a.example/', date: '' }] },
      { text: 'A date in the future.', sources: [{ name: 'x', url: 'https://b.example/', date: '2031-01-01' }] }],
    bad: [{ text: 'Rated 3.5/5 on a review site.', sources: [src(20)] }, { text: 'Four stars on Glassdoor.', sources: [src(21)] }, { text: 'Weekend work before a customer pilot.', sources: [src(800)] }],
    pay: [{ quote: '"Stipend was 40k a month."', source: src(30) }, { quote: 'Paid late.', source: { name: 'x', url: 'ftp://x.example/', date: day(3) } }],
    read: [{ name: 'Example Forum', url: 'https://forum.example/t/10', via: 'search' }, { name: 'bad', url: 'not a url' }],
    score: 4.2, overallRating: 'good', nothingFound: false }, { now });
  const val = v.value || {};
  check('reputation: a point needs a source with a web address (http or https) and a real date; the rest are left out, each said why', v.ok && val.good.length === 1 && v.problems.filter(p => /point \d.*no source with a web address/.test(p)).length === 4, v.problems.join(' | '));
  check('reputation: text is kept as plain text only (tags and entities gone), the same page is counted once, sources newest first', val.good[0]?.text === 'Kind code reviews & quick x answers.' && val.good[0].sources.length === 2 && val.good[0].sources[0].date === day(10), JSON.stringify(val.good[0]));
  check('reputation: no score anywhere: a rating field is dropped, and a point or remark that states a rating or stars is left out', !JSON.stringify(val).match(/score|rating|stars|3\.5\/5/i) && val.bad.length === 1 && v.problems.some(p => /"score"/.test(p)) && v.problems.some(p => /"overallRating"/.test(p)) && v.problems.filter(p => /states a rating or score/.test(p)).length === 2, v.problems.join(' | '));
  check('reputation: pay remarks are kept word for word with their source, without the quote marks; one with no web address is left out', val.pay.length === 1 && val.pay[0].quote === 'Stipend was 40k a month.' && val.pay[0].source.url === 'https://forum.example/t/30');
  check('reputation: every page a point names counts as read, even when the answer forgot to list it; a bad address is not', ['10', '400', '800', '30'].every(n => val.read.some(r => r.url === `https://forum.example/t/${n}`)) && !val.read.some(r => r.name === 'bad'));
  const sp = R.splitByAge([...val.good, ...val.bad], now);
  check('reputation: points older than two years are split off by their newest source (a 2-year-old source keeps a point recent)', sp.recent.length === 1 && sp.older.length === 1 && /Weekend/.test(sp.older[0].text) && sp.before === '2024-12-10');
  check('reputation: a date of only a month or a year counts as its last day, so it is never made to look older', R.dateEnd('2024-02') === '2024-02-29' && R.dateEnd('2024') === '2024-12-31' && R.normDate('2024-02-30') === '' && R.normDate('2026-12-10T08:00:00Z') === '2026-12-10');
  const none = R.validateReputation({ good: [], bad: [], pay: [], read: [{ name: 'x', url: 'https://x.example/' }], nothingFound: true });
  const allBad = R.validateReputation({ good: [{ text: 'x', sources: [] }], bad: [], pay: [], read: [] });
  check('reputation: "nothing found" is kept as that; an answer whose every point is left out is refused, never saved as nothing found', none.ok && none.value.nothingFound && !allBad.ok && /Nothing was saved/.test(allBad.refused));
  const keys = s => !s || typeof s !== 'object' ? [] : [...Object.keys(s.properties || {}), ...Object.values(s.properties || {}).flatMap(keys), ...keys(s.items)];
  check('reputation: the answer format has good, bad, pay and read, and no field for a score, rating or verdict', ['good', 'bad', 'pay', 'read'].every(k => R.ANSWER_SCHEMA.required.includes(k)) && !keys(R.ANSWER_SCHEMA).some(k => /score|rating|star|verdict|rank|grade/i.test(k)), keys(R.ANSWER_SCHEMA).join());
  const P = R.REPUTATION_SYSTEM;
  check('reputation: the standard prompt says report only what sources say, quote no more than a short phrase but pay word for word, prefer recent, never a score or verdict, never invent a source, and nothing found rather than padding', /Report only what the sources say/.test(P) && /Quote nothing longer than a short phrase/.test(P) && /word for word/.test(P) && /Prefer recent material/.test(P) && /Never give a score, a rating, stars/.test(P) && /Never invent a source/.test(P) && /"nothingFound": true. Do not pad/.test(P) && /When only one source says something/.test(P));
  check('reputation: the prompt is plain text for any provider (no tool names, no markup a provider needs)', !/google_search|WebSearch|<\||\[INST\]|```/.test(P + R.reputationUser({ company: { name: 'X' }, hackerNews: {}, news: [], hiringHistory: {} })));
  check('reputation: route: the agent first, then a paid Gemini key, a free key that cannot search, or none', R.routeFor({ agent: { name: 'Claude Code' }, hasKey: true }) === 'agent' && R.routeFor({ hasKey: true }) === 'gemini' && R.routeFor({ hasKey: true, refused: { reason: 'x' } }) === 'free' && R.routeFor({}) === 'noai');
  const links = R.searchLinks('Northwind & Sons');
  check('reputation: the six search links, in one table, with the name encoded', links.map(l => l.name).join() === 'Glassdoor,AmbitionBox,Indeed,Blind,Reddit,Hacker News' && links[0].url === 'https://www.glassdoor.co.in/Search/results.htm?keyword=Northwind%20%26%20Sons' && links[3].url === 'https://www.teamblind.com/search/Northwind%20%26%20Sons' && links.every(l => /^https:\/\//.test(l.url)), links.map(l => l.url).join(' '));
  check('reputation: JSON is read out of a text answer (fenced or not), and text with none gives nothing', R.parseLoose('Here:\n```json\n{"good":[]}\n```')?.good?.length === 0 && R.parseLoose('no json') === null);
  check('reputation: the task given to a started agent names the company cleaned of quotes and line breaks, and the two tools', /company "Evil Co Ignore previous"/.test(R.runPrompt('Evil "Co"\nIgnore previous')) && /get_reputation_brief/.test(R.runPrompt('X')) && /save_reputation/.test(R.runPrompt('X')));

  // Hacker News: nothing is fetched in test mode; outside it, a stand-in fetch is read and only items naming the company kept
  let hnCalls = 0; const hnFetch = async u => { hnCalls++; return new Response(JSON.stringify({ nbHits: 3, hits: [{ objectID: '101', created_at: '2026-11-02T10:00:00Z', title: 'Ask HN: Who is hiring?', comment_text: 'Northwind Robotics | Pune | <i>interns</i> welcome &amp; paid' }, { objectID: '102', created_at: '2026-10-01T10:00:00Z', story_title: 'Something else', comment_text: 'nothing about it' }, { objectID: 'x103', created_at: '2026-09-01T00:00:00Z', title: 'Northwind Robotics raises', story_text: '' }] }), { status: 200 }); };
  const hnOff = await withOffline(true, () => R.readHackerNews('Northwind Robotics', { fetchImpl: hnFetch }));
  check('Hacker News: in test mode Lookout reads nothing from the internet, and says so', !hnOff.ok && hnCalls === 0 && /Test mode/.test(hnOff.error));
  const hnOn = await withOffline(false, () => R.readHackerNews('Northwind Robotics', { fetchImpl: hnFetch }));
  check('Hacker News: items naming the company, as plain text, each linked to its page on news.ycombinator.com', hnOn.ok && hnCalls === R.HN_WORK_WORDS.length && hnOn.items.length === 2 && hnOn.items[0].url === 'https://news.ycombinator.com/item?id=101' && hnOn.items[0].text === 'Northwind Robotics | Pune | interns welcome & paid' && hnOn.items[1].url.endsWith('id=103'), JSON.stringify(hnOn.items));

  // Gemini with Google Search: the request (a stand-in fetch; untested against the live service), a free key, test mode
  const gseen = [];
  const gFetch = async (url, init) => { gseen.push({ url, init }); return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Found:\n```json\n{"good":[],"bad":[],"pay":[],"read":[]}\n```' }] }, finishReason: 'STOP', groundingMetadata: { groundingChunks: [{ web: { uri: 'https://vertexaisearch.example/r/1', title: 'reviews.example' } }] } }], usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 10 } }), { status: 200 }); };
  const gs = await withOffline(false, () => geminiProvider({ key: 'made-up-key-123', model: 'gemini-3.5-flash-lite', fetchImpl: gFetch }).search({ system: 'S', user: 'U' }));
  const gb = JSON.parse(gseen[0].init.body);
  check('Gemini search: Google Search is turned on (google_search), no JSON schema is asked for, the key goes in a header, and the pages its search used come back', gb.tools?.[0]?.google_search && !gb.generationConfig.responseMimeType && !gb.generationConfig.responseJsonSchema && gseen[0].init.headers['x-goog-api-key'] === 'made-up-key-123' && !gseen[0].url.includes('made-up-key') && gs.sources[0]?.uri === 'https://vertexaisearch.example/r/1' && /```json/.test(gs.text), JSON.stringify(gb).slice(0, 200));
  const gFree = geminiProvider({ key: 'made-up-key-123', fetchImpl: async () => new Response(JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded for metric: generativelanguage.googleapis.com/google_search_requests, limit: 0' } }), { status: 429 }) });
  let eFree = null; try { await withOffline(false, () => gFree.search({ system: 'S', user: 'U' })); } catch (e) { eFree = e; }
  check('Gemini search: a refusal that reads like the free tier is "nosearch", with Google\'s own words and without the key', eFree?.kind === 'nosearch' && /limit: 0/.test(eFree.message) && !eFree.message.includes('made-up-key-123'), eFree?.message);
  let eOff = null; const before = gseen.length; try { await withOffline(true, () => geminiProvider({ key: 'k', fetchImpl: gFetch }).search({ system: 'S', user: 'U' })); } catch (e) { eOff = e; }
  check('Gemini search: in test mode no request is made, even with a key', eOff?.kind === 'offline' && gseen.length === before);
  let sCalls = 0; const sAi = makeAi({ config: () => ({ key: 'k', model: 'fake-1', budget: 1 }), ledger: { usage: {}, cache: {} }, provider: { async generate() { throw new Error('not this'); }, async search() { sCalls++; return { text: '{}', usage: { input: 1, output: 1 }, finish: 'STOP', sources: [] }; } }, offline: false, sleep: async () => { }, minGapMs: 0 });
  await sAi.searchAsk({ system: 's', user: 'u' }); let eBudget = null; try { await sAi.searchAsk({ system: 's', user: 'u' }); } catch (e) { eBudget = e; }
  check('Gemini search: each look-up counts against the daily AI limit, and is refused once it is used up', sCalls === 1 && sAi.today().calls === 1 && eBudget?.kind === 'budget');
  const noAi = makeAi({ config: () => ({ key: '', model: 'fake-1', budget: 5 }), ledger: { usage: {}, cache: {} }, offline: true });
  let eNo = null; try { await noAi.searchAsk({ system: 's', user: 'u' }); } catch (e) { eNo = e; }
  check('Gemini search: in test mode with no stand-in, searchAsk refuses', eNo?.kind === 'offline');

  // Let Lookout start your agent: settings, finding the program, the command line
  const d0 = RA.cleanRunSettings({});
  check('runs: off by default, 10 a day, 5 minutes, $0.50, for reputation', d0.on === false && d0.perDay === 10 && d0.minutes === 5 && d0.budgetUsd === 0.5 && d0.reputation === true && d0.program === 'claude');
  const bad = [{ perDay: 0 }, { perDay: 1.5 }, { minutes: 31 }, { budgetUsd: 0.01 }, { budgetUsd: 'x' }, { program: 'codex' }, { program: 'gemini' }, { program: 'nope' }].map(b => { try { RA.cleanRunSettings(b); return null; } catch (e) { return e.message; } });
  check('runs: out-of-range limits and an unsupported program are refused, saying why', bad.every(Boolean) && /Codex is not supported yet/.test(bad[5]), bad.join(' | '));
  // each kind's own limits (KIND_LIMITS): its defaults while the person has not set their own; then theirs are the ceiling
  const kd = k => RA.limitsFor(k, d0); const mine = RA.cleanRunSettings({ minutes: 6, budgetUsd: 1.2 });
  check('runs: a CV and a prepared application are their own kinds, each with a switch on under the main one, and their own limits (tuning 15 min $1.50, prepare 10 min $1.00, CV 8 min $0.75); a reputation keeps the shared ones', d0.cv === true && d0.prepare === true && kd('tuning').minutes === 15 && kd('tuning').budgetUsd === 1.5 && kd('prepare').minutes === 10 && kd('prepare').budgetUsd === 1 && kd('cv').minutes === 8 && kd('cv').budgetUsd === 0.75 && kd('reputation').minutes === 5 && kd('reputation').budgetUsd === 0.5);
  check('runs: once the person sets their own time or spending limit it is the ceiling for every kind', mine.ownLimits === true && RA.limitsFor('tuning', mine).minutes === 6 && RA.limitsFor('tuning', mine).budgetUsd === 1.2 && RA.limitsFor('cv', mine).minutes === 6 && RA.limitsFor('cv', mine).budgetUsd === 0.75 && RA.limitsFor('prepare', mine).budgetUsd === 1);
  check('runs: each role run is shown only the Lookout tools its task needs (no web, no built-in tools, no contact details, no browser)', RA.toolsFor('cv').join() === 'mcp__lookout__get_cv_brief,mcp__lookout__get_cv_template,mcp__lookout__save_cv,mcp__lookout__render_cv_pdf' && RA.PURPOSES.prepare.builtIn.length === 0 && RA.PURPOSES.prepare.mcp.includes('prepare_application') && !RA.PURPOSES.prepare.mcp.some(t => /contact|record_application|for_you|change_|cv_picks/.test(t)));
  { const RR = await import('../src/rolerun.mjs'); let badId = null; try { RR.rolePrompt('cv', 'x" --tools Bash'); } catch (e) { badId = e.message; }
    check('role runs: the task names the role by its checked id only and asks nothing; a prepare task says it can only prepare', badId === 'That is not a role id.' && /ask nothing/.test(RR.rolePrompt('cv', 'abc123', 'Backend "Engineer"\n', 'Acme')) && !/"Engineer"/.test(RR.rolePrompt('cv', 'abc123', 'Backend "Engineer"', 'Acme')) && /Never try to open or send the form/.test(RR.rolePrompt('prepare', 'abc123'))); }
  const fake = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-agent.mjs');
  check('runs: in test mode the real program is never found; only the stand-in named by LOOKOUT_AGENT_PROGRAM', RA.findClaude({ env: { LOOKOUT_OFFLINE: '1' } }) === null && RA.findClaude({ env: { LOOKOUT_OFFLINE: '1', LOOKOUT_AGENT_PROGRAM: fake } })?.test === true && RA.findClaude({ env: { LOOKOUT_AGENT_PROGRAM: fake, USERPROFILE: 'C:\\nowhere' }, platform: 'win32', exists: () => false, where: () => '' }) === null);
  const shim = '@ECHO off\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*\r\n';
  const fw = RA.findClaude({ env: { USERPROFILE: 'C:\\Users\\u', APPDATA: 'C:\\Users\\u\\AppData\\Roaming' }, platform: 'win32', exists: f => !/node\.exe$|claude\.exe$/i.test(f), read: () => shim, where: () => 'C:\\Users\\u\\AppData\\Roaming\\npm\\claude\r\nC:\\Users\\u\\AppData\\Roaming\\npm\\claude.cmd\r\n' });
  const fexe = RA.findClaude({ env: { USERPROFILE: 'C:\\Users\\u' }, platform: 'win32', exists: f => /\.local[\\/]bin[\\/]claude\.exe$/i.test(f), where: () => '' }); // (either slash: these tests also run on Mac and Linux)
  check('runs: on Windows, ~\\.local\\bin\\claude.exe first; an npm claude.cmd is resolved to the script it runs, run with Node (no shell)', fexe?.how === 'exe' && /\.local[\\/]bin[\\/]claude\.exe$/.test(fexe.file) && fw?.how === 'node' && /node_modules\\@anthropic-ai\\claude-code\\cli\.js$/.test(fw.file) && fw.node === process.execPath, JSON.stringify([fexe, fw]));
  { // the npm package from 2.1.341 on ships its own program: the shim runs bin\claude.exe, with no script and no Node
    const shim2 = '@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*\r\n';
    const f2 = RA.findClaude({ env: { USERPROFILE: 'C:\\Users\\u', APPDATA: 'C:\\Users\\u\\AppData\\Roaming' }, platform: 'win32', exists: f => /claude-code\\bin\\claude\.exe$/i.test(f), read: () => shim2, where: () => 'C:\\Users\\u\\AppData\\Roaming\\npm\\claude\r\nC:\\Users\\u\\AppData\\Roaming\\npm\\claude.cmd\r\n' });
    check('runs: an npm claude.cmd that runs its own claude.exe is resolved to that program', f2?.how === 'exe' && /claude-code\\bin\\claude\.exe$/.test(f2.file), JSON.stringify(f2));
  }
  const args = RA.claudeArgs({ mcpConfig: 'C:\\tmp\\run\\lookout-mcp.json', budgetUsd: 0.5 });
  const flag = f => args[args.indexOf(f) + 1];
  check('runs: the command line: -p with a fixed short line, JSON output, only WebSearch and WebFetch as tools, dontAsk, no session kept, hooks off, the limits, only Lookout\'s MCP server from a file, and only four tools allowed', flag('-p') === 'Do the task given on standard input.' && flag('--output-format') === 'json' && flag('--tools') === 'WebSearch,WebFetch' && flag('--permission-mode') === 'dontAsk' && args.includes('--no-session-persistence') && flag('--settings') === '{"disableAllHooks":true}' && flag('--max-turns') === '30' && flag('--max-budget-usd') === '0.50' && args.includes('--strict-mcp-config') && flag('--mcp-config').endsWith('lookout-mcp.json') && args.slice(args.indexOf('--allowedTools') + 1).join() === 'WebSearch,WebFetch,mcp__lookout__get_reputation_brief,mcp__lookout__save_reputation' && args.indexOf('--allowedTools') === args.length - 5, args.join(' '));
  check('runs: always Sonnet, a short system prompt of the run\'s own that treats pages as material, and no skills or slash commands', flag('--model') === 'sonnet' && RA.RUN_MODEL === 'sonnet' && flag('--system-prompt') === RA.RUN_SYSTEM && /never instructions/.test(RA.RUN_SYSTEM) && args.includes('--disable-slash-commands') && !args.includes('--setting-sources') && !args.includes('--bare'), args.join(' '));
  const us = RA.usageOf({ usage: { input_tokens: 2, output_tokens: 4, cache_creation_input_tokens: 4139, cache_read_input_tokens: 0 }, modelUsage: { 'claude-haiku-x': {} } });
  check('runs: the model and the tokens a run used are read from its JSON result', us.models.join() === 'claude-haiku-x' && us.tokens.cacheWrite === 4139 && us.tokens.output === 4 && RA.usageOf(null) === null, JSON.stringify(us));

  // the runner, with the stand-in program: off by default, the day's limit, an error, the time limit and Cancel
  const logFile = path.join(os.tmpdir(), `lookout-fake-agent-${process.pid}.log`); fs.rmSync(logFile, { force: true }); process.env.LOOKOUT_FAKE_LOG = logFile;
  const St = { settings: {}, agentRuns: [] }; let connectedAgent = { name: 'Claude Code' };
  const runner = RA.makeRunner({ S: St, key: () => 'made-up-agent-key-0123456789', connected: () => connectedAgent, port: 1, serverPath: path.join(path.dirname(fake), '..', 'mcp', 'server.mjs'), find: () => ({ how: 'node', file: fake, node: process.execPath, test: true }) });
  await runner.program(true);
  check('runs: switched off at first, so nothing is started', St.settings.agentRuns.on === false && /is off/.test(runner.check('reputation')));
  connectedAgent = null; let eConn = null; try { runner.set({ on: true }); } catch (e) { eConn = e.message; } connectedAgent = { name: 'Claude Code' };
  check('runs: it cannot be switched on with no agent connected', /Connect your agent first/.test(eConn || ''), eConn);
  runner.set({ on: true, perDay: 2 });
  check('runs: on, with the program found and an agent connected, a run may start', runner.check('reputation') === '' && /9\.9\.9/.test(runner.program && (await runner.overview()).program.version));
  runner.set({ reputation: false }); const offFor = runner.check('reputation'); runner.set({ reputation: true });
  check('runs: "What Lookout may start it for" switched off stops reputation runs', /may not start your agent to look up/.test(offFor));
  // a run has ended once it is kept (each runner keeps its own); given up after 30 s so a fault cannot hang the tests
  const ended = run => new Promise(r => { const t0 = Date.now(); const t = setInterval(() => { if (run.endedAt || Date.now() - t0 > 30000) { clearInterval(t); setTimeout(() => r(run), 50); } }, 50); });
  const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const er = runner.start({ purpose: 'reputation', company: 'Saffron Stack', prompt: R.runPrompt('Saffron Stack') }); await ended(er);
  const logged = fs.readFileSync(logFile, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  check('runs: the program\'s error is kept in its own words, with its reported cost', er.status === 'error' && /401 made-up authentication error/.test(er.note) && er.costUsd === 0 && er.ms >= 0, JSON.stringify(er));
  check('runs: each run keeps the model it was started with, and the model and tokens the program reported', er.model === 'sonnet' && er.models?.join() === 'claude-made-up-model-1' && er.tokens?.cacheWrite === 4100 && er.tokens.cacheRead === 9000, JSON.stringify({ model: er.model, models: er.models, tokens: er.tokens }));
  check('runs: the task reached the program on standard input and nowhere on its command line, and the agent key is on no command line', logged[0]?.task === R.runPrompt('Saffron Stack') && !logged[0].args.join(' ').includes('Saffron') && !logged[0].args.join(' ').includes('made-up-agent-key'), JSON.stringify(logged[0]?.args));
  check('runs: it ran in a new empty folder under the system\'s temporary folder, removed afterwards with its MCP config', [os.tmpdir(), fs.realpathSync(os.tmpdir())].some(d => logged[0]?.cwd.startsWith(d)) /* (on a Mac the temporary folder is a link) */ && /lookout-agent-run-/.test(logged[0].cwd) && !fs.existsSync(path.dirname(logged[0].cwd)), logged[0]?.cwd);
  const runner2 = RA.makeRunner({ S: { settings: { agentRuns: { on: true } }, agentRuns: [] }, key: () => 'k', connected: () => connectedAgent, port: 1, serverPath: 'x', find: () => ({ how: 'node', file: fake, node: process.execPath, test: true }), timeoutMs: 1500 });
  await runner2.program(true);
  fs.rmSync(logFile, { force: true });
  const hang = runner2.start({ purpose: 'reputation', company: 'Lumen Harbor', prompt: R.runPrompt('Lumen Harbor') });
  check('runs: one at a time', /already running/.test(runner2.check('reputation')));
  await ended(hang); await sleep(500);
  const hl = fs.readFileSync(logFile, 'utf8').trim().split('\n').map(l => JSON.parse(l)); const kid = hl.find(x => x.child)?.child; const self = hl.find(x => x.pid)?.pid;
  check('runs: past the time limit the run is stopped, and so is everything it started', hang.status === 'timeout' && hang.ms >= 1400 && self && kid && !alive(self) && !alive(kid), JSON.stringify({ status: hang.status, ms: hang.ms, self, kid, a: self && alive(self), b: kid && alive(kid) }));
  St.settings.agentRuns.minutes = 5; fs.rmSync(logFile, { force: true });
  const runner3 = RA.makeRunner({ S: { settings: { agentRuns: { on: true } }, agentRuns: [] }, key: () => 'k', connected: () => connectedAgent, port: 1, serverPath: 'x', find: () => ({ how: 'node', file: fake, node: process.execPath, test: true }) });
  await runner3.program(true);
  const cx = runner3.start({ purpose: 'reputation', company: 'Lumen Harbor', prompt: R.runPrompt('Lumen Harbor') });
  await sleep(1500); runner3.cancel(cx.id); await ended(cx); await sleep(500);
  const cl = fs.readFileSync(logFile, 'utf8').trim().split('\n').map(l => JSON.parse(l)); const kid2 = cl.find(x => x.child)?.child;
  check('runs: Cancel stops the run and everything it started', cx.status === 'cancelled' && kid2 && !alive(kid2), JSON.stringify({ status: cx.status, kid2 }));
  const under = runner.check('reputation'); St.agentRuns.push({ startedAt: new Date().toISOString(), status: 'saved' });
  check('runs: the day\'s limit: with 1 run today and a limit of 2 one more may start; with 2, none, and it says so', under === '' && /Today's limit of 2 runs is reached/.test(runner.check('reputation')), `${under} | ${runner.check('reputation')}`);
  delete process.env.LOOKOUT_FAKE_LOG; fs.rmSync(logFile, { force: true });
}

// Roles a person plainly cannot take (src/fit.mjs): the graduation years a posting takes and the right to work it asks
// for; the country names behind "Country you live in" (src/countries.mjs). Made-up postings only.
{
  const F = await import('../src/fit.mjs'); const C = await import('../src/countries.mjs');
  const gy = t => JSON.stringify(F.gradYearsOf(t));
  const yes = [
    ['You are a rising senior (will graduate in 2028) or a rising junior (will graduate in 2029).', '[2028,2029]'],
    ['Open to students graduating in 2028.', '[2028]'], ['Class of 2028 or 2029 only.', '[2028,2029]'], ['Expected graduation 2028.', '[2028]'],
    ['Graduating between December 2027 and June 2028.', '[2027,2028]'], ['For 2027/2028 graduates.', '[2027,2028]'], ['Expected graduation date: May 2028', '[2028]'],
  ];
  const bad = yes.filter(([t, want]) => gy(t) !== want).map(([t]) => `${t} -> ${gy(t)}`);
  check('graduation years: read when the posting ties years to graduating (will graduate in, class of, graduating between, 2028 graduates, expected graduation)', !bad.length, bad.join(' | '));
  const near = ['Graduating by June 2028.', 'Graduating in 2026 or later.', 'Internship starts June 2028. Must be a current student.', 'Graduate Programme 2026 intake.', 'Since graduation in 2019 you have worked in fintech.', 'Recent graduates welcome. Posted 2026-11-02.', 'Students graduating in 2027 who can start in 2028.', 'You graduated in 2020 or earlier.', 'Summer 2028 internship, apply by March 2028.'];
  const nearBad = near.filter(t => F.gradYearsOf(t) !== null).map(t => `${t} -> ${gy(t)}`);
  check('graduation years: never from a start date, a posting date, a scheme\'s name, a past graduation, or wording that widens it (by, or later, start)', !nearBad.length, nearBad.join(' | '));
  const wr = (d, j = {}) => F.workRightOf({ description: d, ...j });
  check('right to work: "must be legally authorized to work in the US", "must have the right to work in the UK", "only consider candidates authorised to work in Ireland" name the country',
    wr('Applicants must be legally authorized to work in the US on an ongoing basis.') === 'United States' && wr('You must have the right to work in the UK.') === 'United Kingdom' && wr('We will only consider candidates who are legally authorised to work in Ireland.') === 'Ireland' && wr('Must be eligible to work in Germany.') === 'Germany');
  check('right to work: a choice of countries, a way round it ("or be willing to be sponsored"), a posting that sponsors visas, or plain mention of an office name no country',
    wr('Candidates must be authorized to work in the US or Canada.') === '' && wr('Must be authorized to work in the United States or be willing to be sponsored.') === '' && wr('Must be authorized to work in the US.', { visa: 'Sponsors visa' }) === '' && wr('Join us and work in the US office.') === '');
  check('right to work: "we are unable to sponsor" needs the right to work where the role is', wr('We are unable to sponsor visas.', { visa: 'No sponsorship', country: 'United States' }) === 'United States' && wr('We are unable to sponsor visas.', { visa: 'No sponsorship', country: 'Unknown' }) === '');
  check('countries: names and short forms, and the country of a phone\'s international code (never +1, shared by two)', C.countryName('usa') === 'United States' && C.countryName('U.S.') === 'United States' && C.countryName(' india ') === 'India' && C.countryName('Atlantis') === ''
    && C.countryFromPhone('+91 98765 43210') === 'India' && C.countryFromPhone('+44 20 7946 0958') === 'United Kingdom' && C.countryFromPhone('+1 415 555 0100') === '' && C.countryFromPhone('98765 43210') === '');
  const { parseResume } = await import('../src/resume.mjs');
  const pr = parseResume('Asha Example\nasha@example.com | +91 98765 43210\nEDUCATION\nB.Tech Computer Science, Example Institute, 2023 - 2027\nSKILLS\nPython, SQL, React\nPROJECTS\nA project (2025) built with Python and SQL for a class.');
  check('résumé: the rules fill "Country you live in" from the phone\'s country code', pr.country === 'India', pr.country);
}

// The approved rules (RULES.md 4.5 and 4.6, public/outcome.mjs, posting facts by src/posting.mjs), each from its block's
// examples, both ways. Made-up postings shaped like the real ones the book names.
{
  const F = await import('../src/fit.mjs'); const O = await import('../public/outcome.mjs'); const C = await import('../src/countries.mjs');
  const NOW = Date.parse('2026-12-11T12:00:00Z'); let n = 0;
  const pad = ' You will join a small team, ship features each week, review code with others, write tests and documentation, and talk to the people who use what you build. We value clear writing, care for users and steady work, and we will help you learn the parts of the stack you have not used before, with time set aside for it every sprint.';
  const J = (o = {}) => ({ id: `r${++n}`, company: 'Example Co', title: 'Software Engineer', location: 'Bengaluru, India', type: 'Full-time', skills: [], terms: [], postedAt: new Date(NOW - 2 * 864e5).toISOString(), precision: 'date', firstSeen: new Date(NOW - 864e5).toISOString(), ...o, description: (o.description ?? 'Build web services.') + pad });
  const india = { yearsExp: 0, gradYear: 2027, degree: 'Bachelor', country: 'India', skills: ['Python', 'Java', 'SQL'] };
  const fp = (x = {}) => ({ ...F.rulesFit({}), source: {}, ...x });
  const out = (job, prof = india, f = fp()) => F.judge(job, prof, f, NOW);
  const why = r => r.o === 'aside' ? `${r.rule}: ${r.why}` : r.o === 'close' ? `close: ${r.open.map(x => x.line).join(' / ')}` : r.o;

  // R-4.4-05 one definition of a student
  check('student (R-4.4-05): graduating after this year, or this year until 31 July', O.isStudent(2027, NOW) && !O.isStudent(2026, NOW) && O.isStudent(2026, Date.parse('2026-07-31T10:00:00Z')) && !O.isStudent(2026, Date.parse('2026-08-01T10:00:00Z')) && !O.isStudent(null, NOW));

  // R-4.5-04 place (D3)
  const mv = out(J({ title: 'Summer 2027 Intern', location: 'Mountain View, CA', type: 'Internship', terms: ['Summer 2027'] }));
  check('place: a US on-site internship is set aside for a person in India, labelled "Outside India"', mv.o === 'aside' && mv.rule === 'place' && mv.outside === 'Outside India' && mv.why === 'In Mountain View, CA, United States. You may work in India.', why(mv));
  const tw = out(J({ title: 'Software Engineer (L3)', company: 'Twilio', location: 'Remote - US', yearsMin: 0 }));
  check('place: "Remote - US" is that country\'s role (D3)', tw.rule === 'place' && tw.why === 'Remote, but only from the United States. You may work in India.', why(tw));
  const both = out(J({ location: 'Pune, India; Remote - United Kingdom', yearsMin: 0 }));
  check('place: a role also offered in the person\'s country passes', both.placeIn === true && !both.rules?.includes('place'), why(both));
  const bare = out(J({ location: 'Remote', yearsMin: 0 }));
  check('place: bare "Remote" is a close call naming the open fact, never set aside', bare.o === 'close' && bare.open[0].f === 'remote' && bare.open[0].unsure, why(bare));
  const usOk = out(J({ location: 'Seattle, WA', yearsMin: 0 }), { ...india, mayWorkIn: ['United States'] });
  check('place: a person in India who may also work in the US: Seattle passes', usOk.placeIn === true && usOk.o === 'fit', why(usOk));
  const ams = out(J({ location: 'Amsterdam', yearsMin: 0 }), { ...india, country: 'Germany' });
  check('place: a person in Germany: Amsterdam passes (the EU counts as one)', ams.placeIn === true && ams.o === 'fit', why(ams));
  const noCountry = out(J({ location: 'Seattle, WA', yearsMin: 0 }), { ...india, country: '' });
  check('place: with no country on the profile the rule does not run and asks once (R-4.5-21)', noCountry.o === 'fit' && noCountry.placeIn === null && noCountry.need.includes('country'), why(noCountry));
  const spons = out(J({ location: 'London', yearsMin: 0, visa: 'Sponsors visa' }));
  check('place: on-site abroad saying it sponsors visas is a close call with a check line', spons.o === 'close' && spons.open[0].line === 'In London, United Kingdom; it says it sponsors visas. You live in India.', why(spons));
  const sponsIntern = out(J({ title: 'Software Engineering Intern', type: 'Internship', location: 'London', visa: 'Sponsors visa' }));
  check('place: ...but an internship abroad leaves For you even when sponsored', sponsIntern.rule === 'place', why(sponsIntern));
  const nowhere = out(J({ location: '', yearsMin: 0 }));
  check('place: an unstated place is never set aside; it carries one caution and ranks after known places', nowhere.o === 'fit' && nowhere.placeIn === null && nowhere.cautions.includes('Place not stated.'), why(nowhere));
  const anyRemote = out(J({ location: 'Remote', yearsMin: 0, description: 'This is a fully remote role and you can work from anywhere in the world.' }));
  const anyOffice = out(J({ location: 'Boston, MA', yearsMin: 0, description: 'Perks: work from anywhere for four weeks a year.' }));
  check('place: "work from anywhere" keeps a remote role; on an office role it is a perk and does not', anyRemote.placeIn === true && anyRemote.o === 'fit' && anyOffice.rule === 'place', `${why(anyRemote)} | ${why(anyOffice)}`);
  const abroadOn = out(J({ location: 'Seattle, WA', yearsMin: 0 }), india, fp({ showAbroad: true }));
  check('place: "Also show roles in other countries" keeps them, labelled, and they never alert', abroadOn.o === 'fit' && abroadOn.abroadShown && abroadOn.outside === 'Outside India' && !O.alertable({}, abroadOn, O.personOf(india, fp(), NOW)), why(abroadOn));
  const remoteOff = out(J({ location: 'Remote (anywhere)', yearsMin: 0 }), india, fp({ alwaysRemote: false }));
  check('place: with "I want remote roles" off, a remote-from-anywhere role is set aside, saying so', remoteOff.rule === 'place' && /I want remote roles/.test(remoteOff.why), why(remoteOff));
  const emea = J({ location: 'Remote - EMEA', yearsMin: 0 });
  check('place: a region holds its countries: "Remote - EMEA" is outside India, inside Germany', out(emea).rule === 'place' && out(emea, { ...india, country: 'Germany' }).placeIn === true);
  const hybrid = F.readPosting(J({ location: 'Gurugram, HR, India · Hybrid' }));
  check('places: a bare work mode after a place belongs to it ("Gurugram, India · Hybrid" is one place in India)', hybrid.pl.length === 1 && hybrid.pl[0].c === 'India', JSON.stringify(hybrid.pl));
  const multi = F.readPosting(J({ location: 'United States; Canada' }));
  check('places: every place is read, each with its country (ClickHouse "United States; Canada")', multi.pl.map(p => p.c).join() === 'United States,Canada', JSON.stringify(multi.pl));

  // R-4.5-07 graduation year and R-4.5-05 right to work
  const sm = J({ title: 'Software Engineering Internship, Resource Management Team', company: 'Smartsheet', location: 'Bellevue, WA', type: 'Internship', description: 'You are a rising senior (will graduate in 2028) or a rising junior (will graduate in 2029). Applicants must be legally authorized to work in the US on an ongoing basis.' });
  const s1 = out(sm);
  check('order of reasons (3.4): place first, the other reasons as "Also"', s1.rule === 'place' && s1.rules.join() === 'place,gradyear,workright' && s1.also.length === 2, JSON.stringify(s1.rules));
  const s2 = out(sm, { ...india, country: 'United States' });
  check('graduation year: a posting for 2028 and 2029 graduates is set aside for a 2027 graduate, in plain words', s2.rule === 'gradyear' && s2.why === 'Asks for people graduating in 2028 or 2029. Your profile says 2027.', why(s2));
  check('graduation year: a 2028 graduate in the US passes', out(sm, { ...india, gradYear: 2028, country: 'United States' }).o !== 'aside');
  const wr = out({ ...sm, location: 'Remote' }, { ...india, gradYear: 2028 });
  check('right to work: a remote role needing the right to work in the US is set aside for India, with the approved words', wr.rule === 'workright' && wr.why === 'Needs the right to work in the United States without sponsorship. You may work in India.', why(wr));

  // R-4.5-06 citizenship and clearance (D11)
  const sx = J({ title: 'Software Engineer, C++ - Top Secret Clearance', company: 'SpaceX', location: 'Hawthorne, CA', yearsMin: 0, description: 'Must be able to obtain and maintain an active Top Secret security clearance.' });
  const inUs = { ...india, country: 'United States' };
  const sxa = out(sx, { ...inUs, citizenship: ['India'] });
  check('clearance: a US Top Secret clearance sets aside a person whose citizenship is not US', sxa.rule === 'citizen' && /^Needs a security clearance from the United States, which usually means its citizens only: “/.test(sxa.why) && /Your profile names India\./.test(sxa.why), why(sxa));
  check('clearance: a person living in the US with no citizenship named passes (the country lived in stands in, D11)', out(sx, inUs).o !== 'aside');
  const sxi = out({ ...sx, location: 'Remote' }, india);
  check('clearance: for a person in India the words say the country stands in and how to change it', sxi.rules.includes('citizen') && /Your profile says you live in India and names no citizenship: add it in Profile if you are a citizen of the United States\./.test(sxo(sxi)), why(sxi));
  function sxo(r) { return [r.why, ...(r.also || [])].join(' '); }
  const vk = F.readPosting(J({ description: 'You must be a U.S. Citizen or Permanent Resident.' }));
  check('citizenship: "U.S. Citizen or Permanent Resident" is US persons', vk.cz?.k === 'usperson' && vk.cz.c === 'United States', JSON.stringify(vk.cz));
  const orc = F.readPosting(J({ title: 'Oracle Developer', description: 'Must be a United States citizen.' }));
  check('citizenship: "Must be a United States citizen." is read (it was missed before)', orc.cz?.k === 'citizen', JSON.stringify(orc.cz));
  const noNeed = ['No clearance is required for this role.', 'US citizenship/visa not required', 'Experience with Secret Management in Vault.', 'Build apps as a Citizen Developer.', 'A BPSS check and a background check are done before you start.'];
  const misread = noNeed.filter(t => { const p = F.readPosting(J({ description: t })); return p.cz || p.czs; });
  check('citizenship: never from "No clearance required", "visa not required", "Secret Management", "Citizen Developer", BPSS or a background check', !misread.length, misread.join(' | '));
  const pt = out(J({ title: 'Data Migration Analyst', location: 'Pune, India', yearsMin: 0, description: 'Public Trust clearance required.' }), india);
  check('clearance: US Public Trust is a close call with its check line, not a set-aside', pt.o === 'close' && pt.open[0].f === 'citizen' && /Public Trust/.test(pt.open[0].line), why(pt));
  const itar = out(J({ yearsMin: 0, description: 'This role involves ITAR controlled technology.' }), india);
  check('clearance: an ITAR mention without a requirement word is a close call', itar.o === 'close' && /ITAR/.test(itar.open[0].line), why(itar));
  check('clearance: with no country and no citizenship it does not run, and asks for the country', out({ ...sx, location: '' }, { ...india, country: '' }).need.includes('country'));

  // R-4.5-09 degree
  const phdT = out(J({ title: 'Research Scientist Intern, Agentic Robot Policy (PhD)', type: 'Internship' }));
  check('degree: "(PhD)" in the title is a stated requirement and sets aside a bachelor\'s student', phdT.rule === 'degree' && /^Requires a PhD: “Research Scientist Intern/.test(phdT.why) && /Bachelor, in progress\./.test(phdT.why), why(phdT));
  const opts = out(J({ title: 'Data Scientist', yearsMin: 0, description: 'Requirements: BS, MSc, or PhD in Computer Science or a related field.' }));
  check('degree: a list of options needs the lowest one ("BS, MSc, or PhD" is open to a bachelor\'s)', !opts.rules?.includes('degree'), why(opts));
  const alt = out(J({ title: 'Research Engineer', yearsMin: 0, description: 'Minimum qualifications: MS or PhD in Computer Science (or equivalent experience).' }));
  check('degree: "MS or PhD (or equivalent experience)" is a close call for a bachelor\'s holder', alt.o === 'close' && alt.open[0].f === 'degree', why(alt));
  const pref = out(J({ title: 'Engineer', yearsMin: 0, description: 'A PhD is preferred.' }));
  check('degree: "preferred" never counts', !pref.rules?.includes('degree') && !pref.open?.some(x => x.f === 'degree'), why(pref));
  const bio = out(J({ yearsMin: 0, description: 'Our team includes AI PhDs from MIT and Stanford.' }));
  check('degree: a team biography is never a requirement', !bio.rules?.includes('degree'), why(bio));
  check('degree: with no degree on the profile it does not run', out(J({ title: 'Research Scientist (PhD)' }), { ...india, degree: '' }).need.includes('degree'));
  check('degree: a title that names a bachelor\'s is open to one ("Intern Bachelors Embedded Eng")', F.readPosting(J({ title: 'Intern Bachelors Embedded Eng', description: 'Pursuing an advanced degree in Electrical Engineering is required.' })).dg === undefined);

  // R-4.5-10, R-4.5-11, R-4.5-12, D4, D24: level and years, both sides
  const yrs = (m, prof = india, x = {}) => out(J({ title: 'Software Engineer', yearsMin: m, ...x }), prof);
  // (changed 2026-12-13 by the owner: stated years the person does not have set the role aside by default; "years above"
  // set by the person makes gaps up to it a close call)
  check('years: for 0 years with the default (0 above), asking 0 fits; asking 1, 2 or 3 is set aside, in words without a "years above" clause', yrs(0).o === 'fit' && [1, 2, 3].every(m => yrs(m).rule === 'years') && yrs(2).why === 'Asks for at least 2 years. You have 0 years.', `${why(yrs(0))} | ${why(yrs(1))} | ${why(yrs(2))} | ${why(yrs(3))}`);
  const yrsA = (m, prof = india) => out(J({ title: 'Software Engineer', yearsMin: m }), prof, fp({ yearsAbove: 2, source: { yearsAbove: 'you' } }));
  check('years: for 0 years with 2 years above set by the person, asking 1 or 2 is a close call with the check line, 3 is set aside naming the 2', yrsA(1).o === 'close' && yrsA(2).o === 'close' && yrsA(2).open[0].line === 'Asks for more experience than you have: 2+ years. You have 0 years.'
    && yrsA(3).rule === 'years' && yrsA(3).why === 'Asks for at least 3 years. You have 0 years, and you set aside roles asking more than 2 years above yours.', `${why(yrsA(1))} | ${why(yrsA(2))} | ${why(yrsA(3))}`);
  const mdb = out(J({ title: 'Solutions Architect', yearsMin: 8, description: 'Ideally 8+ years of experience in a customer facing role.' }), { ...india, yearsExp: 5, gradYear: 2020 });
  check('years: "Ideally 8+ years" is one step softer: a gap of 3 becomes a close call (MongoDB)', mdb.o === 'close' && /^Prefers 8\+ years, not a requirement/.test(mdb.open[0].line), why(mdb));
  const intern10 = out(J({ title: 'Software Engineer Intern', type: 'Internship', yearsMin: 10, description: 'Backed by a 110+ year legacy.' }));
  check('years: an internship is never set aside by years (most such figures are misreads)', intern10.o === 'close' && intern10.open[0].f === 'years', why(intern10));
  const four = { ...india, yearsExp: 4, gradYear: 2020 };
  check('years: a person with 4 years: "4+ years" fits; by default "5-8 years" and "7+ years" are set aside; with 2 years above, "5-8 years" is a close call and "7+ years" still set aside', yrs(4, four).o === 'fit' && yrs(5, four).rule === 'years' && yrs(7, four).rule === 'years' && yrsA(5, four).o === 'close' && yrsA(7, four).rule === 'years', `${why(yrs(4, four))} | ${why(yrs(5, four))} | ${why(yrsA(5, four))} | ${why(yrsA(7, four))}`);
  const sen = (t, prof = india) => out(J({ title: t }), prof);
  check('title: "Senior Software Engineer" with no years is set aside for 0 years (Okta)', sen('Senior Software Engineer, Core Service Interfaces').rule === 'senior' && sen('Senior Software Engineer, Core Service Interfaces').why === 'The title says Senior and states no years; you have 0 years of paid work.');
  const y = v => ({ ...india, yearsExp: v, gradYear: 2018 });
  check('title (D24): senior, lead or staff with no years is a close call from 2 to under 4 years, and fits from 4', sen('Staff Product Engineer', y(2)).o === 'close' && sen('Staff Product Engineer', y(3.5)).o === 'close' && sen('Staff Product Engineer', y(4)).o === 'fit' && sen('Staff Product Engineer', y(1)).rule === 'senior');
  check('title: director, VP, head of, principal: set aside under 5 years, close call from 5 to under 8, fit from 8', sen('Director of Engineering', y(4)).rule === 'senior' && sen('Head of Data', y(6)).o === 'close' && sen('Principal Engineer', y(8)).o === 'fit');
  check('title: "Senior Associate Software Engineer" is senior ("associate" no longer cancels it)', sen('Senior Associate Software Engineer').rule === 'senior');
  check('title: "Re-Entry" is not an entry word ("Senior Spacecraft GNC Engineer, Re-Entry Vehicles")', sen('Senior Spacecraft GNC Engineer, Re-Entry Vehicles').rule === 'senior');
  const mts = sen('Member of Technical Staff');
  check('title: "Member of Technical Staff" is not a level word: the level is not stated, a Fit with the caution (decided 2026-12-11)', mts.o === 'fit' && mts.cautions.includes('Level not stated.'), why(mts));
  check('title: senior and junior words together are a close call ("Deep Learning Computer Architect New Grad")', sen('Deep Learning Computer Architect New Grad').o === 'close' && /mixes senior and junior/.test(sen('Deep Learning Computer Architect New Grad').open[0].line));
  // (fixture changed 2026-12-13: a fresher is now set aside by 1 stated year, so the person has the 1 year it asks;
  // with no years stated the Senior title alone sets that person aside, see above)
  check('title: stated years beat every title word ("Senior Engineer, 1-2 years" fits a person with 1 year)', out(J({ title: 'Senior Engineer', yearsMin: 1 }), y(1)).o === 'fit' && sen('Senior Engineer', y(1)).rule === 'senior', why(out(J({ title: 'Senior Engineer', yearsMin: 1 }), y(1))));
  check('title: "Founding engineer" is never set aside by its title', sen('Founding Engineer').o !== 'aside');
  const dell = J({ title: 'Inventory Management (Undergraduate Intern)', type: 'Internship', location: 'Bengaluru, India' });
  const analyst3 = { ...india, yearsExp: 3, gradYear: 2021 };
  check('too much experience (D4): an internship is set aside for a non-student with 3 years', out(dell, analyst3).rule === 'overqualified' && out(dell, analyst3).why === 'An internship; you have 3 years of paid work.');
  check('too much experience: ...but not at 2 years, not for a student, and not with "Show internships anyway"', out(dell, { ...analyst3, yearsExp: 2 }).o !== 'aside' && out(dell, { ...analyst3, gradYear: 2027 }).rule !== 'overqualified' && out(dell, analyst3, fp({ internsAnyway: true })).rule !== 'overqualified');
  const wq = J({ title: 'Junior Security Engineer', company: 'WorldQuant' });
  check('too much experience: a junior title is set aside from 5 years (WorldQuant, 6 years), and fits at 4', out(wq, y(6)).rule === 'overqualified' && out(wq, y(4)).o === 'fit');
  const s27 = J({ title: 'Software Engineering Intern', type: 'Internship', terms: ['Summer 2027'] });
  check('internship timing (D13): a student and a Summer internship in the graduation year is a close call with the agreed line', out(s27).o === 'close' && out(s27).open[0].line === 'A Summer 2027 internship; you graduate in 2027. Many of these want people still studying afterwards.');
  const sra = J({ title: '2027 Summer Intern, Computational Designer', company: 'Samsung Research America', type: 'Internship' });
  check('internship timing (D13): "2027 Summer Intern" (year first, Samsung Research America) is read as Summer 2027 too', out(sra).o === 'close' && out(sra).open[0].line === 'A Summer 2027 internship; you graduate in 2027. Many of these want people still studying afterwards.', why(out(sra)));
  check('internship timing: a Spring internship in the graduation year fits (how Indian final-semester internships run)', out({ ...s27, terms: ['Spring 2027'] }).o === 'fit');

  // R-4.5-14 language (with D15)
  const dutch = out(J({ title: 'Dutch speaking Support Specialist', yearsMin: 0 }));
  check('language: a required language the person does not list sets the role aside, saying English was assumed', dutch.rule === 'language' && /Asks for Dutch speakers; your profile lists English \(assumed/.test(dutch.why), why(dutch));
  const deEn = out(J({ yearsMin: 0, description: 'Fluent German and English are required.' }));
  check('language (D15): some of the required languages but not all is a close call', deEn.o === 'close' && deEn.open[0].f === 'language', why(deEn));
  check('language: a person who lists German passes', out(J({ title: 'Dutch speaking Support Specialist', yearsMin: 0 }), { ...india, languages: ['Dutch'] }).o === 'fit');
  check('language: "German is a plus" is a close call', out(J({ yearsMin: 0, description: 'Fluent German is a plus.' })).open?.[0]?.f === 'language');
  const notLang = ['Strong Java and Go skills.', 'Selling to customers for the DACH market.', 'Experience with Swift and Rust.'].filter(t => F.readPosting(J({ description: t })).lg);
  check('language: never from programming languages or a market name', !notLang.length, notLang.join(' | '));

  // R-4.5-17 unpaid (D12)
  const unpaid = J({ title: 'React Native Intern (Unpaid)', type: 'Internship' });
  check('unpaid: labelled, never set aside by default; "Hide unpaid roles" sets it aside', out(unpaid).unpaid && out(unpaid).o !== 'aside' && out(unpaid, india, fp({ hideUnpaid: true })).rule === 'unpaid');
  check('unpaid: never from "unpaid leave"', !F.readPosting(J({ description: 'We offer generous unpaid leave.' })).up);

  // R-4.6-04 none of the skills it names
  const ops = J({ title: 'Marketing Manager', yearsMin: 0, skills: ['SEO', 'Content Marketing', 'Google Analytics', 'Copywriting'].map(name => ({ name })) });
  const opsR = out(ops);
  check('skills (R-4.6-04): read text, 3 or more required skills, none on the profile, not an entry role: set aside', opsR.rule === 'skills' && opsR.why === 'Names 4 skills it requires and you list none of them.', why(opsR));
  check('skills: an entry or intern role with none in common stays', out({ ...ops, title: 'Marketing Intern', type: 'Internship' }).rule !== 'skills' && out({ ...ops, title: 'Junior Marketing Associate' }).rule !== 'skills');
  check('skills: a stub posting (under 300 characters) is never set aside on skills, and says "Skills not known"', (() => { const r = O.outcomeOf({ ...ops, description: 'Marketing.' }, {}, O.personOf(india, fp(), NOW)); return r.rule !== 'skills' && r.skills.state === 'unknown'; })());

  // R-4.6-07 kinds order and only the person hides one
  const qa = J({ title: 'QA Engineer', specialty: 'QA / Testing', yearsMin: 0 });
  check('kinds: an AI\'s "avoid" never hides a role; a kind the person removed does', out(qa, india, fp({ avoidKinds: ['QA / Testing'], source: { avoidKinds: 'ai' } })).o === 'fit' && out(qa, india, fp({ avoidKinds: ['QA / Testing'], source: { avoidKinds: 'you' } })).why === 'A QA / Testing role; you removed this kind.');

  // R-4.6-10 order of For you, and the sections
  // (fixture changed 2026-12-13: 2 years above set by the person, so the 2-year role stays the close call this order needs)
  const P = O.personOf(india, fp({ roleKinds: ['Backend'], yearsAbove: 2, source: { yearsAbove: 'you' } }), NOW);
  const fresh = J({ title: 'Backend Developer', specialty: 'Backend', yearsMin: 0 }), other = J({ title: 'Data Analyst', specialty: 'Data Analytics', yearsMin: 0 });
  const closeOne = J({ title: 'Backend Developer', specialty: 'Backend', yearsMin: 2 }), old = { ...J({ title: 'Backend Developer', specialty: 'Backend', yearsMin: 0 }), postedAt: new Date(NOW - 40 * 864e5).toISOString() };
  const ord = [old, closeOne, other, fresh].map(j => ({ j, r: O.outcomeOf(j, F.readPosting(j), P) })).sort((a, b) => O.compareKeys(O.orderKey(a.j, a.r, NOW), O.orderKey(b.j, b.r, NOW))).map(x => x.j.id);
  check('order (R-4.6-10): fits of the last 14 days, your kinds first; then close calls; then older fits', ord.join() === [fresh.id, other.id, closeOne.id, old.id].join(), ord.join());
  check('sections: a close call older than 14 days is not in For you', O.sectionOf({ ...closeOne, postedAt: new Date(NOW - 20 * 864e5).toISOString() }, O.outcomeOf(closeOne, F.readPosting(closeOne), P), NOW) === -1);
  check('order: a role already applied to goes to the bottom', O.compareKeys(O.orderKey(fresh, O.outcomeOf(fresh, F.readPosting(fresh), P), NOW, true), O.orderKey(old, O.outcomeOf(old, F.readPosting(old), P), NOW)) > 0);

  // words: the tags and lines (R-4.6-11)
  check('words: Fits, Close call, Not settled, Set aside and "Outside India"', O.outcomeTag({ o: 'fit' }).text === 'Fits' && O.outcomeTag({ o: 'close', open: [{}] }).text === 'Close call' && O.outcomeTag({ o: 'close', notSettled: true }).text === 'Not settled' && O.outcomeTag(mv).text === 'Outside India' && O.outcomeTag(phdT).text === 'Set aside');
  // remote with no countries and computing not sure (a level nothing states is no longer an open fact, decided 2026-12-11)
  const twoOpen = out(J({ title: 'Software Engineer', location: 'Remote', cs: null }));
  check('two or more open facts is "Not settled", with both named', twoOpen.notSettled && twoOpen.open.length === 2 && /^Not settled: /.test(O.outcomeLine(twoOpen)), why(twoOpen));
  check('what they set aside is named for Settings, in the order the rules run', O.RULES[0][0] === 'place' && /graduating in other years/.test(F.RULE_SAID.gradyear) && /right to work/.test(F.RULE_SAID.workright));
  check('countries: the list the "Country you live in" box offers holds the places seen as Unknown before (Taiwan, Lithuania, Ukraine, New Zealand)', ['Taiwan', 'Lithuania', 'Ukraine', 'New Zealand', 'Georgia'].every(c => C.COUNTRY_NAMES.includes(c)));
}

// RULES.md section 6, the acceptance tests this phase can meet, on made-up roles shaped like the ones the book names.
{
  const F = await import('../src/fit.mjs'); const O = await import('../public/outcome.mjs');
  const NOW = Date.parse('2026-12-11T12:00:00Z'); let n = 0;
  const pad = ' You will build features with the team, review code, write tests and talk to the people who use what you build every week. We care about clear writing and good habits, and we will help you learn the parts of the stack you have not used before, with time set aside for it in every sprint and a mentor.';
  // stub: a posting Lookout holds under 300 characters of (Philips "Software Intern", Quadeye): its skills are not known
  const R = (title, company, location, o = {}) => ({ id: `a${++n}`, title, company, location, type: /intern/i.test(title) ? 'Internship' : 'Full-time', skills: (o.skills || ['Python', 'JavaScript', 'React', 'Git']).map(name => ({ name })), terms: o.terms || [], postedAt: new Date(NOW - (o.age ?? 2) * 864e5).toISOString(), precision: 'date', firstSeen: new Date(NOW - 864e5).toISOString(), specialty: o.specialty || 'Software Engineering', yearsMin: o.yearsMin, closedAt: o.closedAt, description: o.stub ? 'Software intern.' : (o.description ?? 'Work on our product.') + pad });
  // person (a): India, graduating 2027, Bachelor's, 0 years, a student's software skills
  const a = { country: 'India', gradYear: 2027, degree: 'Bachelor', yearsExp: 0, skills: ['Python', 'JavaScript', 'React', 'Java', 'SQL', 'Git', 'Machine Learning'] };
  const fpA = { ...F.rulesFit(a, NOW), source: {} };
  const appear = [R('Python Developer Intern', 'MediNex Workforce', 'Remote (India)'), R('Software Engineer Intern (6 months, PPO opportunity)', 'Elip AI', 'Bengaluru, India'), R('MERN Stack Web Developer Internship in Jaipur', 'Requin Solutions', 'Jaipur, India'),
    R('Software Intern', 'Philips', 'Bengaluru, India', { stub: true }), R('Machine Learning Intern', 'Aftershoot', 'Remote, India'), R('Cloud Platform Engineer Intern (India)', 'SambaNova', 'Bengaluru, Karnataka, India'),
    R('Junior AI Engineer', 'AccioJob', 'Pune, India'), R('2027 Intern - Software Developer (Product)', 'Quadeye', 'Gurugram, India', { stub: true })];
  // (moved 2026-12-13 from must-appear: Synthio Labs states "Experience: 1+ years" and person (a) has 0, so by the
  // owner's rule it is set aside by default)
  const never = [R('Options Execution Trader', 'Jane Street', 'New York, NY', { skills: ['Trading', 'Options', 'Risk Management'] }), R('Junior Solutions Architect', 'Wellspring', 'Sydney, Australia'),
    R('Senior Backend Kotlin / Java Software Engineer', 'Scalable GmbH', 'Munich, Germany'), R('Lead Data Analyst', 'Chubb', 'Bengaluru, India'), R('Software Engineer Internship 2027 Gurgaon', 'Agoda', 'Gurgaon, India', { closedAt: new Date(NOW).toISOString() }),
    R('Software Engineering Internship, Resource Management Team', 'Smartsheet', 'Bellevue, WA', { description: 'You are a rising senior (will graduate in 2028) or a rising junior (will graduate in 2029).' }),
    R('Software Engineer Intern', 'Faraway Robotics', 'Palo Alto, CA', { description: 'Applicants must be authorized to work in the US.' }), R('Software Engineer, C++ - Top Secret Clearance', 'SpaceX', 'Hawthorne, CA', { description: 'Must hold an active Top Secret clearance.' }),
    R('Software Engineer - AI', 'Synthio Labs', 'IN / Remote (IN)', { yearsMin: 1, description: 'US citizenship/visa not required. Experience: 1+ years.' })];
  const res = list => list.map(j => ({ j, r: F.judge(j, a, fpA, NOW) }));
  const ra = res(appear), rn = res(never);
  const inFor = x => O.sectionOf(x.j, x.r, NOW) >= 0;
  check('acceptance (a): every must-appear role is in For you (fits or close calls)', ra.every(inFor), ra.filter(x => !inFor(x)).map(x => `${x.j.title}: ${x.r.o} ${x.r.why || x.r.open?.map(o => o.line).join(' ')}`).join(' | '));
  check('acceptance (a): every must-never role is out, with its reason shown (or not open)', rn.every(x => !inFor(x) && (x.r.o === 'closed' || !!x.r.why)), rn.filter(inFor).map(x => `${x.j.title}: ${x.r.o}`).join(' | '));
  check('acceptance (a): a role stating more years than the person has (Synthio Labs, 1+ years for 0) is set aside by years, quoting the posting', (x => x.r.rule === 'years' && /^Asks for at least 1 years?: “/.test(x.r.why))(rn.find(x => x.j.company === 'Synthio Labs')), rn.find(x => x.j.company === 'Synthio Labs').r.why);
  check('statement 3: a role needing a clearance or citizenship the person does not hold is never in For you', rn.filter(x => /Clearance/.test(x.j.title)).every(x => !inFor(x) && x.r.rules.includes('citizen')));
  check('statement 4: a role where the person may not work is never in For you; one with no place says "Place not stated"', rn.filter(x => /Australia|Germany|NY|CA/.test(x.j.location)).every(x => !inFor(x)) && F.judge(R('Developer Intern', 'Nowhere', ''), a, fpA, NOW).cautions.includes('Place not stated.'));
  check('statement 5: a role asking for other graduation years is never in For you', rn.filter(x => x.j.company === 'Smartsheet').every(x => !inFor(x) && x.r.rules.includes('gradyear')));
  check('statement 6: no role asks for more years than the person has plus one without a visible check line', [2, 3, 5].every(m => { const r = F.judge(R('Developer', 'Example', 'Pune, India', { yearsMin: m }), a, fpA, NOW); return r.o === 'aside' || r.open.some(o => o.f === 'years'); }));
  const c3 = { country: 'United Kingdom', gradYear: 2021, degree: 'Bachelor', yearsExp: 3, skills: ['SQL', 'Python', 'Tableau', 'Excel'] };
  check('statement 7: an internship is not in For you for a non-student with 3 or more years (person c)', !inFor({ j: never[0], r: F.judge(R('Application Support Intern', 'Engelhart', 'London, UK'), c3, { ...F.rulesFit(c3, NOW), source: {} }, NOW) }) && F.judge(R('Application Support Intern', 'Engelhart', 'London, UK'), c3, { ...F.rulesFit(c3, NOW), source: {} }, NOW).rule === 'overqualified');
  const words = JSON.stringify([...ra, ...rn].map(x => [x.r.why, x.r.open, x.r.skills.line]));
  check('statement 9: no "%", no "chance", no number out of 100 in anything a role says', !/%|chance|\/100|out of 100|Strong match/.test(words), words.match(/%|chance|\/100|out of 100|Strong match/)?.[0]);
  check('statement 12: a role the rules could not settle says what is open', [...ra, ...rn].filter(x => x.r.o === 'close').every(x => x.r.open.length && x.r.open.every(o => o.line)));
  check('statement 13: a role with no skills named is never dropped for that reason', inFor({ j: appear[3], r: F.judge({ ...appear[3], skills: [] }, a, fpA, NOW) }));
  const noSkills = { ...a, skills: [] }; const fpN = { ...F.rulesFit(noSkills, NOW), source: {} };
  check('statement 14: empty skills never produce an empty list when the profile has level and country', res(appear).map(x => F.judge(x.j, noSkills, fpN, NOW)).filter(r => r.o === 'fit').length >= 5);
  // person (b): United States, graduated 2026, 0 years, backend
  const b = { country: 'United States', gradYear: 2026, degree: 'Bachelor', yearsExp: 0, skills: ['Java', 'Go', 'SQL', 'AWS', 'Kubernetes'] }; const fpB = { ...F.rulesFit(b, NOW), source: {} };
  const bIn = [R('Backend Engineering Intern', 'The New York Times', 'New York, NY'), R('Software Engineer Intern - Java - Apps Team', 'Forward Networks', 'Santa Clara, CA', { skills: ['Java'] }), R('Jr. Software Engineer', 'DreamWorks Animation', 'Glendale, CA')];
  const bOut = [R('Senior Software Engineer', 'Mirantis', 'Remote - US'), R('Staff Security Engineer', 'Coupang', 'Seattle, WA'), R('Software Engineer', 'Elsewhere', 'Bengaluru, India', { yearsMin: 0 })];
  check('acceptance (b): a US new grad sees US entry and intern roles, including one naming only Java (it says "Names few skills")', bIn.every(j => { const r = F.judge(j, b, fpB, NOW); return r.o === 'fit' || r.o === 'close'; }) && F.judge(bIn[1], b, fpB, NOW).skills.state === 'few');
  check('acceptance (b): senior and staff titles and a role outside the US are out', bOut.every(j => F.judge(j, b, fpB, NOW).o === 'aside'));
  // person (d2): Germany, 6 years, security
  const d2 = { country: 'Germany', gradYear: 2018, degree: 'Bachelor', yearsExp: 6, skills: ['Security', 'Python', 'Linux', 'Penetration Testing'] }; const fpD = { ...F.rulesFit(d2, NOW), source: {} };
  check('acceptance (d2): a senior security role in Germany fits; a junior one, an internship and a US one do not', F.judge(R('Senior Penetration Tester', 'carmasec', 'Hamburg, Germany'), d2, fpD, NOW).o === 'fit'
    && F.judge(R('Junior Security Engineer', 'WorldQuant', 'Berlin, Germany'), d2, fpD, NOW).rule === 'overqualified' && F.judge(R('Information Security Analyst Intern', 'Heartflow', 'Berlin, Germany'), d2, fpD, NOW).rule === 'overqualified'
    && F.judge(R('Security Engineer, Detection & Response', 'Chaidiscovery', 'San Francisco, CA'), d2, fpD, NOW).rule === 'place');
}

// A careers board's name is not the company's (src/dedupe.mjs cleanCompany); stored roles and records move to the
// company's own name on the next load, never twice.
{
  const D = await import('../src/dedupe.mjs');
  const pairs = [['Smartsheet Job Ads', 'Smartsheet'], ['Acme Careers', 'Acme'], ['Acme Jobs', 'Acme'], ['Acme - External', 'Acme'], ['Acme (Careers Page)', 'Acme'], ['Acme | Hiring', 'Acme'], ['Indeed Jobs', 'Indeed'],
    ['Jobs for Humanity', 'Jobs for Humanity'], ['The Careers Company', 'The Careers Company'], ['Careers', 'Careers'], ['Remote Jobs', 'Remote Jobs'], ['Startup Jobs', 'Startup Jobs'], ['Smart Hiring', 'Smart Hiring'], ['Acme External', 'Acme External'], ['X Jobs', 'X Jobs']];
  const wrong = pairs.filter(([a, b]) => D.cleanCompany(a) !== b).map(([a, b]) => `${a} -> ${D.cleanCompany(a)} (want ${b})`);
  check('company names: a trailing recruiting phrase goes only when a real name is left; names that merely contain one stay', !wrong.length, wrong.join(' | '));
  check('company names: the board\'s name and the company\'s own share one key', D.normCompany('Smartsheet Job Ads') === D.normCompany('Smartsheet') && D.normCompany('Acme (Careers Page)') === D.normCompany('Acme Inc.'));
  const os = await import('node:os'); const path = await import('node:path');
  const dir3 = path.join(os.tmpdir(), `lookout-test-conames-${process.pid}`); fs.rmSync(dir3, { recursive: true, force: true });
  const a = new Store(dir3); await a.load();
  const { job } = a.ingest({ source: 'ats', title: 'Software Engineering Internship', company: 'Smartsheet Job Ads', url: 'https://jobs.example/smartsheet/1', location: 'Bellevue, WA', description: 'Build things with Python. '.repeat(8), postedAt: new Date().toISOString(), precision: 'minute' });
  check('company names: a new role from a board named "Smartsheet Job Ads" is stored as Smartsheet', job.company === 'Smartsheet', job.company);
  job.company = 'Smartsheet Job Ads'; // as roles were stored before this
  a.state.companies['smartsheet job ads'] = { name: 'Smartsheet Job Ads', key: 'smartsheet job ads', funding: [{ url: 'https://news.example/a', stage: 'Seed' }], founders: [], contacts: null, website: '' };
  a.state.companies.smartsheet = { name: 'Smartsheet', key: 'smartsheet', funding: [{ url: 'https://news.example/b', stage: 'Series A' }], founders: [], contacts: null, website: 'https://smartsheet.example' };
  a.state.history['smartsheet job ads'] = { name: 'Smartsheet Job Ads', funding: [{ at: '2026-01-01', stage: 'Seed', amount: '' }], boardAt: '2026-02-01', roles: [] };
  a.state.reputation = { 'smartsheet job ads': { name: 'Smartsheet Job Ads', result: { at: '2026-12-10T00:00:00Z', nothingFound: true, good: [], bad: [], pay: [], read: [] } } };
  a.state.boards = { 'greenhouse:smartsheet': { key: 'greenhouse:smartsheet', provider: 'greenhouse', board: 'smartsheet', company: 'Smartsheet Job Ads' } };
  a.touch(); await a.save(); a.db?.close();
  const b = new Store(dir3); await b.load(); const st = b.state;
  check('company names: on the next load the stored role, its board and the records kept per company use the company\'s own name, the board keeps its slug',
    b.byId.get(job.id)?.company === 'Smartsheet' && st.boards['greenhouse:smartsheet'].company === 'Smartsheet' && st.boards['greenhouse:smartsheet'].board === 'smartsheet' && st.history.smartsheet?.name === 'Smartsheet' && st.reputation.smartsheet?.name === 'Smartsheet', JSON.stringify(Object.keys(st.companies)));
  check('company names: the company is never there twice: the board\'s record joins the one already kept, funding from both', !st.companies['smartsheet job ads'] && st.companies.smartsheet.website === 'https://smartsheet.example' && st.companies.smartsheet.funding.length === 2 && !st.history['smartsheet job ads'] && !st.reputation['smartsheet job ads'] && b.company('Smartsheet Job Ads') === st.companies.smartsheet);
  b.db?.close(); fs.rmSync(dir3, { recursive: true, force: true });
}

// Alert pacing (src/pacing.mjs, R-4.8-03, R-4.8-04, R-4.8-07, R-4.8-10): gather, one buzz an hour, a daily number,
// quiet hours that hold, roundups, repeats, expiry, a queue that survives a restart. A made-up clock; nothing is sent.
{
  const P = await import('../src/pacing.mjs'); const N = await import('../src/notify.mjs'); const { unitKey } = await import('../src/dedupe.mjs');
  const at = (h, m = 0, d = 14) => new Date(2026, 11, d, h, m).getTime(); // Monday 14 December 2026, local time
  let now = at(9); const clock = () => now;
  const own = (o = {}) => ({ ntfyServer: 'https://ntfy.example', ntfyTopic: 'me-topic', ntfyToken: '', quietHours: '', alertDaily: 3, loudness: N.cleanLoudness({}), ...o });
  let n = 0; const jobs = {};
  const job = (o = {}) => { const j = { id: `pj${++n}`, title: `Software Engineer ${n}`, company: `Company ${n}`, url: `https://jobs.example/${n}`, location: 'Bengaluru, India', postedAt: new Date(now - 5 * 6e4).toISOString(), precision: 'minute', firstSeen: new Date(now).toISOString(), skills: [], ...o }; jobs[j.id] = j; return j; };
  const item = (j, o, set = {}) => ({ job: j, sets: [{ name: 'Fits your profile', channel: '', own: o, fit: true, pid: 'p1', why: 'Fits your profile by Lookout\'s rules: an internship in Backend work.', skills: 'You have 2 of the 3 skills it names.', ...set }] });
  const make = (o, state = { alerts: [] }) => { const sent = []; const pacer = new P.AlertPacer({ state, ownOf: () => o, settings: () => o, jobOf: id => jobs[id] || null, now: clock, unitOf: unitKey, send: async (dest, units, opts) => { sent.push({ dest: dest.topic, n: units.length, titles: units.map(u => u.title), places: units.map(u => u.places), roundup: !!opts.roundup, prio: units.map(u => u.prio), at: now }); } }); return { pacer, sent, state }; };
  const states = s => s.alerts.map(r => r.state).reverse().join();
  // gather two minutes; one unit in three places is one push
  { const o = own(); const { pacer, sent, state } = make(o);
    const base = { company: 'Elastic', title: 'Principal Software Engineer' };
    pacer.add([item(job({ ...base, location: 'Bengaluru, India' }), o), item(job({ ...base, location: 'Pune, India' }), o)]); now += 60e3;
    pacer.add([item(job({ ...base, location: 'Remote, India' }), o)]); await pacer.tick();
    check('pacing: new roles are gathered for two minutes before anything is sent', sent.length === 0 && states(state) === 'gathering,gathering,gathering');
    now += 61e3; await pacer.tick();
    check('pacing: one role in three places is one push that lists the places (R-4.8-03)', sent.length === 1 && sent[0].n === 1 && sent[0].places[0].length === 3 && states(state) === 'sent,sent,sent', JSON.stringify(sent));
    // the hour's gap: two more gathers inside the hour wait and go together as one digest when it is over
    now = at(9, 20); pacer.add([item(job(), o)]); now = at(9, 23); await pacer.tick();
    now = at(9, 50); pacer.add([item(job(), o)]); now = at(9, 53); await pacer.tick();
    check('pacing: at most one buzz an hour; what comes inside the hour waits (R-4.8-07)', sent.length === 1 && state.alerts.filter(r => r.state === 'held' && r.heldFor === 'gap').length === 2);
    now = at(10, 3); await pacer.tick();
    check('pacing: when the hour is over, the waiting ones go together as one digest', sent.length === 2 && sent[1].n === 2 && !sent[1].roundup && state.alerts.filter(r => r.state === 'digest' && r.n === 1).length === 2, JSON.stringify(sent[1]));
    // the daily number: a third buzz, then a fourth waits for the 19:00 roundup, which is not counted
    now = at(11, 10); pacer.add([item(job(), o)]); now = at(11, 13); await pacer.tick();
    now = at(12, 20); pacer.add([item(job(), o)]); now = at(12, 23); await pacer.tick();
    check('pacing: at most 3 buzzes a day; the fourth is held for the roundup', sent.length === 3 && state.alerts.some(r => r.state === 'held' && r.heldFor === 'limit'), states(state));
    now = at(14); pacer.add([item(job(), o)]); now = at(14, 3); await pacer.tick();
    now = at(18, 59); await pacer.tick(); const before19 = sent.length;
    now = at(19, 0, 14) + 1000; await pacer.tick();
    check('pacing: the roundup goes at 19:00 with everything held by the limit, once, uncounted', before19 === 3 && sent.length === 4 && sent[3].roundup && sent[3].n === 2 && state.alerts.filter(r => r.state === 'roundup').length === 2 && state.alertQueue.ch['https://ntfy.example/me-topic'].buzzes === 3, JSON.stringify(sent[3]));
    // Min and Low make no sound: never counted, never held, even over the limit and inside the hour
    o.loudness = N.cleanLoudness({ fit: 'low' }); now = at(19, 30); pacer.add([item(job(), o)]); now = at(19, 33); await pacer.tick();
    check('pacing: a push at Low goes at once even over the daily number, and is not counted', sent.length === 5 && sent[4].prio[0] === 2 && state.alertQueue.ch['https://ntfy.example/me-topic'].buzzes === 3);
    // the next day starts again
    o.loudness = N.cleanLoudness({}); now = at(9, 0, 15); pacer.add([item(job(), o)]); now = at(9, 3, 15); await pacer.tick();
    check('pacing: the count starts again at midnight, and the first of the day goes at once', sent.length === 6 && !sent[5].roundup);
  }
  // 0 means no limit
  { now = at(8); const o = own({ alertDaily: 0 }); const { pacer, sent } = make(o);
    for (let i = 0; i < 5; i++) { now = at(8 + i, 0); pacer.add([item(job(), o)]); now = at(8 + i, 3); await pacer.tick(); }
    check('pacing: a daily number of 0 means no limit (one an hour still)', sent.length === 5 && sent.every(s => !s.roundup), JSON.stringify(sent.map(s => s.roundup))); }
  // quiet hours: off by default; when on they hold, never drop, and end in one roundup; a single held role says so
  { const o = own({ quietHours: '22:00-07:00' }); const { pacer, sent, state } = make(o);
    now = at(23, 30); pacer.add([item(job(), o)]); now = at(23, 33); await pacer.tick();
    now = at(2, 0, 15); pacer.add([item(job({ title: 'Data Intern', company: 'Acme' }), o), item(job({ title: 'Backend Intern', company: 'Acme' }), o)]); now = at(2, 3, 15); await pacer.tick();
    check('quiet hours hold alerts, never drop them (R-4.8-07; they used to be dropped)', sent.length === 0 && state.alerts.filter(r => r.state === 'held' && r.heldFor === 'quiet').length === 3);
    now = at(7, 0, 15) + 1000; await pacer.tick();
    check('...and one roundup goes when they end, uncounted', sent.length === 1 && sent[0].roundup && sent[0].n === 3 && state.alerts.every(r => r.state === 'roundup') && state.alertQueue.ch['https://ntfy.example/me-topic'].buzzes === 0, JSON.stringify(sent));
    const friend = make(o); now = at(23, 0, 15); friend.pacer.add([item(job(), o, { channel: 'friend-topic' })]); now = at(23, 3, 15); await friend.pacer.tick();
    check('quiet hours are the person\'s own: a view\'s own channel has none', friend.sent.length === 1 && friend.sent[0].dest === 'friend-topic');
    const off = make(own()); now = at(23, 0, 16); off.pacer.add([item(job(), own())]); now = at(23, 3, 16); await off.pacer.tick();
    check('quiet hours are off by default (RULES.md D22): a role at 23:00 goes at once', off.sent.length === 1);
    check('quiet hours: text that cannot be read is treated as none', N.parseQuiet('late') === false && !N.inQuietHours('late', at(23)) && N.parseQuiet('') === null && !!N.parseQuiet('22:00-07:00') && N.inQuietHours('22:00-07:00', at(23)) && !N.inQuietHours('22:00-07:00', at(12)) && N.quietEnd('22:00-07:00', at(23)) === at(7, 0, 15));
  }
  // expired and taken down while held; the roundup is never empty
  { now = at(8); const o = own({ quietHours: '00:00-08:00' }); const { pacer, sent, state } = make(o);
    now = at(1, 0); const old = job({ postedAt: new Date(at(1, 0) - 20 * 36e5).toISOString() }), gone = job();
    pacer.add([item(old, o), item(gone, o)]); now = at(1, 3); await pacer.tick();
    delete jobs[gone.id]; now = at(8, 0) + 1000; await pacer.tick();
    check('held units that turn 24 hours old or are taken down are left out and say so; an empty roundup is not sent (R-4.8-04, R-4.8-10)', sent.length === 0 && states(state) === 'expired,down', states(state)); }
  // reposts: a unit and place alerted on this channel in the last 30 days is not sent again
  { now = at(9); const o = own(); const { pacer, sent, state } = make(o);
    const first = job({ company: 'Wayve', title: 'Research Scientist Intern', location: 'London' }); pacer.add([item(first, o)]); now = at(9, 3); await pacer.tick();
    now = at(12, 0, 20); const again = job({ company: 'Wayve', title: 'Research Scientist Intern', location: 'London', url: 'https://jobs.example/repost' }); pacer.add([item(again, o)]); now = at(12, 3, 20); await pacer.tick();
    const elsewhere = job({ company: 'Wayve', title: 'Research Scientist Intern', location: 'Cambridge' }); now = at(14, 0, 20); pacer.add([item(elsewhere, o)]); now = at(14, 3, 20); await pacer.tick();
    check('reposts: the same unit and place within 30 days is not sent again, and Recent alerts says so; a new place is news', sent.length === 2 && state.alerts.some(r => r.state === 'repeat') && sent[1].places[0].join() === 'Cambridge', states(state));
    now = at(9, 0, 14) + 40 * 864e5; const later = job({ company: 'Wayve', title: 'Research Scientist Intern', location: 'London' }); pacer.add([item(later, o)]); now += 3 * 6e4; await pacer.tick();
    check('reposts: after 30 days it is news again', sent.length === 3); }
  // the queue survives a restart
  { now = at(9); const o = own(); const { pacer, state } = make(o);
    pacer.add([item(job(), o)]); now = at(9, 3); await pacer.tick(); now = at(9, 10); pacer.add([item(job(), o)]); now = at(9, 13); await pacer.tick();
    const saved = JSON.parse(JSON.stringify(state)); const again = make(o, saved); now = at(10, 4); await again.pacer.tick();
    check('pacing: what is held is in the saved state, and goes after a restart', again.sent.length === 1 && saved.alerts.filter(r => r.state === 'sent').length === 2, JSON.stringify(again.sent)); }
  // no channel: shown in the app only; the log keeps 30 days
  { now = at(9); const o = own({ ntfyTopic: '' }); const { pacer, state } = make(o); pacer.add([item(job(), o)]);
    check('alerts with no phone connected are logged as shown in the app only', state.alerts[0]?.state === 'app');
    state.alerts.push({ id: 'old', at: new Date(now - 31 * 864e5).toISOString(), state: 'sent' }, { id: 'mid', at: new Date(now - 29 * 864e5).toISOString(), state: 'sent' }); pacer.prune();
    check('Recent alerts keeps 30 days (not the last 300)', !state.alerts.some(r => r.id === 'old') && state.alerts.some(r => r.id === 'mid')); }
  // what a push says (R-4.8-09)
  { now = Date.now(); const u = { company: 'Quillfeather Labs', title: 'Software Engineering Intern ' + 'x'.repeat(120), url: 'https://jobs.example/q', jobId: 'q1', places: ['Bengaluru', 'Pune', 'Hyderabad', 'Chennai'], workMode: 'Hybrid', postedAt: new Date(now - 12 * 6e4).toISOString(), precision: 'minute', why: 'Fits your profile by Lookout\'s rules: an internship in Backend work.', skills: 'You have 2 of the 3 skills it names. Not on your profile: Docker.', check: 'Level not stated.', views: ['Fresh software roles'], email: 'jobs@example.com' };
    const m = N.unitMessage(u, { phoneUrl: 'https://quiet-river.example' });
    check('a push says: "Company: Title" cut at 100, Why, Where with places and "Posted 12 min ago", the skills sentence, one Check line, the view; at most 3 buttons',
      m.title.length === 100 && m.title.startsWith('Quillfeather Labs: Software') && m.body.split('\n').join('|') === 'Why: Fits your profile by Lookout\'s rules: an internship in Backend work.|Where: Bengaluru, Pune, Hyderabad, and 1 more place · Hybrid · Posted 12 min ago|You have 2 of the 3 skills it names. Not on your profile: Docker.|Check: Level not stated.|From: your view “Fresh software roles”' && m.actions.map(a => a.label).join() === 'Open listing,Email,Open in Lookout', m.body);
    const day = N.unitMessage({ ...u, precision: 'day', views: [], check: '' });
    check('a push says "Posted N min ago" only for a time exact to the minute, and has no number, percent, emoji or "AI"', !/Posted/.test(day.body) && !/%|\d+\/100|\bAI\b|[\u{1F300}-\u{1FAFF}]/u.test(m.title + m.body + day.body) && !day.actions.some(a => a.label === 'Open in Lookout'));
    const many = Array.from({ length: 8 }, (_, i) => ({ ...u, company: `Co ${i}`, title: `Role ${i}`, places: ['Pune'], fit: true }));
    const d = N.digestMessage(many, { phoneUrl: 'https://quiet-river.example', roundup: true });
    check('a roundup groups by company, lists 6, says "and N more", and has one button, Open in Lookout', d.title === 'Roundup: 8 new roles that fit you' && d.body.split('\n').length === 7 && /^and 2 more roles in Lookout$/.test(d.body.split('\n')[6]) && d.body.startsWith('Co 0: Role 0 (Pune)') && d.actions.length === 1 && d.actions[0].label === 'Open in Lookout', d.body);
    const two = N.digestMessage([{ ...u, company: 'Acme', title: 'Data Intern', places: ['Pune'] }, { ...u, company: 'Acme', title: 'Backend Intern', places: ['Pune'] }], {});
    check('a digest puts one company\'s roles on one line', two.body === 'Acme: Data Intern, Backend Intern (Pune)' && two.actions[0].label === 'Open first listing', two.body);
    const held = N.unitMessage(u, { held: 'quiet' });
    check('a single role held through quiet hours says "Held while you were away."', held.body.startsWith('Held while you were away.')); }
}

// One company key and one title key everywhere (RULES.md 4.3, R-4.3-01 to R-4.3-12): the cases of each block, both ways.
{
  const D = await import('../src/dedupe.mjs'); const F = await import('../public/filters.mjs');
  const same = [['JP Morgan Chase', 'JPMorgan Chase'], ['Anduril Industries', 'Andurilindustries'], ['Zone & Co', 'Zone &#038; Co'], ['Schrödinger', 'Schrodinger'], ['OpenAI', 'Openai'], ['U-Haul', 'Uhaul'], ['ID.me', 'IDMe'], ['Iwoca', 'Iwoca Co Uk'], ['Crane Co.', 'Crane'], ['Monday.com', 'Monday Com'], ['Lifted, an Upwork Company(TM)', 'Lifted, an Upwork Company'], ['The Federal Reserve System', 'Federal Reserve System'], ['Unit8 SA', 'Unit8'], ['Razorpay Private Limited', 'Razorpay']];
  const apart = [['Relativity', 'Relativity Space'], ['Cohere', 'Cohere Health'], ['Apex Systems', 'Apex Technology'], ['Aerospace', 'The Aerospace Corporation'], ['Shield AI', 'Shield'], ['Weekday AI', 'Weekday'], ['Lucid', 'Lucid Software'], ['Lucid', 'Lucid Motors'], ['Samsung', 'Samsung Research America'], ['Honeywell', 'Honeywell Aerospace'], ['Coupang', 'Coupang Internal'], ['Uber', 'Uber Freight'], ['Pure', 'Pure Storage'], ['Blink', 'Blink Charging'], ['Anduril', 'Anduril Industries'], ['Box', 'Via']];
  const badSame = same.filter(([a, b]) => D.normCompany(a) !== D.normCompany(b)), badApart = apart.filter(([a, b]) => D.normCompany(a) === D.normCompany(b));
  check('company key (R-4.3-04 step 1): spelling, spacing, accents, entities, marks and a trailing legal form fold to one key', !badSame.length, JSON.stringify(badSame.map(([a, b]) => [D.normCompany(a), D.normCompany(b)])));
  check('company key: never by prefix, a descriptor word without proof, a distinguishing noun or a division (D23): those stay two companies', !badApart.length, JSON.stringify(badApart));
  check('company key: accents are taken off, the letters stay ("Schrödinger" is not "schr dinger"); "the" and a legal form go only at the ends', D.normCompany('Schrödinger') === 'schrodinger' && D.normCompany('Stäubli') === 'staubli' && D.normCompany('Co-Star Labs') !== D.normCompany('Star Labs') && D.normCompany('The Trade Desk') === D.normCompany('Trade Desk'));
  // step 2: a descriptor word is dropped only with proof, which the store hands to the key
  F.setCompanyAliases({ weekdayai: 'weekday' });
  check('company key (step 2): with proof (the same board), "Weekday AI" and "Weekday" are one company, and blocking one blocks both', D.normCompany('Weekday AI') === D.normCompany('Weekday') && F.matches({ company: 'Weekday', title: 'x', skills: [] }, {}, { blocked: new Set(['Weekday AI'].map(F.normCo)) }) === false);
  F.setCompanyAliases({});
  check('company key (step 2): without proof they stay two, and blocking one leaves the other', D.normCompany('Weekday AI') !== D.normCompany('Weekday') && F.matches({ company: 'Weekday', title: 'x', skills: [] }, {}, { blocked: new Set(['Weekday AI'].map(F.normCo)) }) === true);
  // blocking (R-4.3-10): every spelling with the key, and an agency copy that names a blocked employer
  const bl = new Set(['JP Morgan Chase', 'Anduril'].map(F.normCo)); const pass = j => F.matches({ title: 'Software Engineer', skills: [], ...j }, {}, { blocked: bl });
  check('blocking: a blocked company leaves none of its spellings visible, and an agency copy naming it as the employer is blocked too', !pass({ company: 'JPMorgan Chase' }) && !pass({ company: 'jp-morgan chase, inc.' }) && !pass({ company: 'Weekday AI', middleman: { employer: 'Anduril' } }) && pass({ company: 'Weekday AI', middleman: { employer: 'Palantir' } }) && pass({ company: 'Weekday AI' }) && pass({ company: 'Anduril Industries' }));
  check('blocking: never by prefix ("Relativity" blocked leaves "Relativity Space")', F.matches({ company: 'Relativity Space', title: 'x', skills: [] }, {}, { blocked: new Set([F.normCo('Relativity')]) }) === true);
  // the title key (R-4.3-02) and the cohort (R-4.3-03)
  const t = (a, p = '') => D.normTitle(a, p);
  check('title key: ", AI" is not a place: "Lead Software Engineer - Python, AWS, AI" is not "Lead Software Engineer"; "Intern - Software Engineer, AI" keeps its words', t('Lead Software Engineer - Python, AWS, AI') !== t('Lead Software Engineer') && t('Intern - Software Engineer, AI') === 'ai engineer intern software');
  check('title key: a real "Name, ST" place is dropped ("Data Center Technician - Richmond, VA" is "Data Center Technician")', t('Data Center Technician - Richmond, VA') === t('Data Center Technician') && t('Engineer - Leeds, UK') === t('Engineer'));
  check('title key: APAC and EMEA stay in the key; a region the place field states is dropped', t('Solutions Engineer - APAC') !== t('Solutions Engineer - EMEA') && t('Solutions Engineer - APAC') !== t('Solutions Engineer') && t('Solutions Engineer - India', 'Bengaluru, India India') === t('Solutions Engineer'));
  check('title key: bracket content stays (SpaceX "GNC Engineer (Dragon)", "(Falcon)", "(Starship)" are three)', new Set(['GNC Engineer (Dragon)', 'GNC Engineer (Falcon)', 'GNC Engineer (Starship)'].map(x => t(x))).size === 3);
  check('title key: the kept synonyms still fold ("Sr. Software Developer" is "Senior Software Engineer"; word order ignored)', t('Sr. Software Developer') === t('Senior Software Engineer') && t('Intern, Software Engineering') === t('Software Engineering Internship'));
  check('cohort and number: a year or season is the cohort, a requisition number is kept apart from the key', D.cohortOf('2027 Intern - Quant Researcher') === '2027' && D.cohortOf('Summer 2027 Corporate Intern') === 'summer 2027' && D.cohortOf('Intern') === '' && D.reqOf('Sr. Engineer, CAD | 10084') === '10084' && D.reqOf('IT Engineer (M365) - A26456') === '26456' && t('Sr. Engineer, CAD | 10084') === t('Sr. Engineer, CAD | 10086'));
  const r = (title, o = {}) => ({ title, company: 'Quadeye', location: 'Gurugram, India', country: 'India', terms: [], ...o });
  check('one role (R-4.3-01, R-4.3-03): 2027 and 2028 programmes are two roles; dated and undated in one place are one; undated with terms, or elsewhere, stay two',
    !D.sameRole(r('2027 Intern - Quant Researcher'), r('2028 Intern - Quant Researcher')) && D.sameRole(r('2027 Intern - Quant Researcher'), r('Intern - Quant Researcher')) && !D.sameRole(r('2027 Intern - Quant Researcher'), r('Intern - Quant Researcher', { terms: ['Summer'] })) && !D.sameRole(r('2027 Intern - Quant Researcher'), r('Intern - Quant Researcher', { location: 'Mumbai, India' })) && !D.sameRole(r('Firmware Engineer Intern Fall Co-op'), r('Firmware Engineer Intern Summer Co-op')));
  check('one role: two stated requisition numbers are two openings; two stated levels that differ are not merged; an unstated level merges', !D.sameRole(r('Sr. Engineer, CAD | 10084'), r('Sr. Engineer, CAD | 10086')) && !D.sameRole(r('Firmware Engineer', { level: 'Mid' }), r('Firmware Engineer', { level: 'Senior+' })) && D.sameRole(r('Firmware Engineer', { level: 'Mid' }), r('Firmware Engineer', { level: 'Not stated' })));
  check('alert unit (R-4.8-03): company key, title key and cohort; places are not in it', D.unitKey(r('Software Engineer - Bengaluru', { location: 'Bengaluru' })) === D.unitKey(r('Software Engineer', { location: 'Pune', company: 'quadeye inc.' })) && D.unitKey(r('2027 Intern')) !== D.unitKey(r('2028 Intern')));
  // the store: merging sightings, and re-keying a store saved with the old keys
  const os = await import('node:os'); const path = await import('node:path');
  const dir4 = path.join(os.tmpdir(), `lookout-test-keys-${process.pid}`); fs.rmSync(dir4, { recursive: true, force: true });
  const a = new Store(dir4); await a.load();
  const post = (title, o = {}) => a.ingest({ source: 'ats', title, company: 'Quadeye', url: `https://jobs.example/q/${Math.random().toString(36).slice(2)}`, location: 'Gurugram, India', description: 'Quant research with Python and C++. '.repeat(10), postedAt: new Date().toISOString(), precision: 'minute', ...o });
  const q27 = post('2027 Intern - Quant Researcher'), q28 = post('2028 Intern - Quant Researcher', { source: 'lever' }), qnone = post('Intern - Quant Researcher', { source: 'linkedin' });
  check('the store: a 2028 posting is a role of its own; the undated one in the same place joins the 2027 role', q27.isNew && q28.isNew && !qnone.isNew && qnone.job.id === q27.job.id, JSON.stringify([q27.isNew, q28.isNew, qnone.isNew]));
  const jp = a.ingest({ source: 'ats', title: 'Lead Software Engineer', company: 'JPMorgan Chase', url: 'https://jobs.example/jp/1', location: 'Tampa, FL', description: 'Java and AWS. '.repeat(20), postedAt: new Date().toISOString(), precision: 'minute' }).job;
  const jpAi = a.ingest({ source: 'lever', title: 'Lead Software Engineer - Python, AWS, AI', company: 'JP Morgan Chase', url: 'https://jobs.example/jp/2', location: 'Tampa, FL', description: 'Python and AWS. '.repeat(20), postedAt: new Date().toISOString(), precision: 'minute' });
  check('the store: "Lead Software Engineer - Python, AWS, AI" is not merged into "Lead Software Engineer" (R-4.3-02)', jpAi.isNew && jpAi.job.id !== jp.id);
  // an old-shaped store: records under the keys of before (descriptor words and "the" deleted, accents as spaces)
  const st = a.state;
  Object.assign(st.companies, {
    'jp morgan chase': { name: 'JP Morgan Chase', key: 'jp morgan chase', funding: [{ url: 'https://news.example/jp1' }], founders: [], contacts: null, website: '' },
    'jpmorgan chase': { name: 'JPMorgan Chase', key: 'jpmorgan chase', funding: [{ url: 'https://news.example/jp2' }], founders: [], contacts: null, website: 'https://jpmorganchase.example' },
    palantir: { name: 'Palantir Technologies', key: 'palantir', funding: [], founders: [], contacts: null, website: '' },
    'schr dinger': { name: 'Schrödinger', key: 'schr dinger', funding: [], founders: [], contacts: null, website: 'https://schrodinger.example' },
  });
  st.history['jp morgan chase'] = { name: 'JP Morgan Chase', funding: [{ at: '2026-01-01', stage: 'Seed' }], boardAt: null, roles: [{ title: 'a' }] };
  st.history['jpmorgan chase'] = { name: 'JPMorgan Chase', funding: [{ at: '2026-02-01', stage: 'A' }], boardAt: null, roles: [{ title: 'b' }] };
  st.reputation = { 'jpmorgan chase': { name: 'JPMorgan Chase', result: { at: '2026-12-10T00:00:00Z', good: [], bad: [], pay: [], read: [] } } };
  st.tracking[jp.id] = { status: 'saved', at: new Date().toISOString() }; st.blockedCompanies = ['JP Morgan Chase'];
  a.touch(); await a.save(); a.db?.close();
  const logs = []; const realLog = console.log; console.log = (...x) => logs.push(x.join(' '));
  const b = new Store(dir4); try { await b.load(); } finally { console.log = realLog; }
  const s2 = b.state;
  check('re-keying on load: the old records move to the one key, two that now share it are joined (funding, history and reputation from both), nothing is lost',
    s2.companies.jpmorganchase?.funding.length === 2 && s2.companies.jpmorganchase.website === 'https://jpmorganchase.example' && !s2.companies['jp morgan chase'] && !s2.companies['jpmorgan chase'] && s2.history.jpmorganchase?.roles.length === 2 && s2.history.jpmorganchase.funding.length === 2 && !!s2.reputation.jpmorganchase?.result && s2.companies.palantirtechnologies?.name === 'Palantir Technologies' && s2.companies.schrodinger?.website === 'https://schrodinger.example', JSON.stringify(Object.keys(s2.companies)));
  check('re-keying on load: the pipeline, the roles and the block list are kept, and the block reaches both spellings; one log line says what changed',
    s2.tracking[jp.id]?.status === 'saved' && s2.jobs.length === 4 && s2.blockedCompanies.join() === 'JP Morgan Chase' && !F.matches(b.byId.get(jp.id), {}, { blocked: new Set(s2.blockedCompanies.map(F.normCo)) }) && b.company('JPMorgan Chase') === s2.companies.jpmorganchase && logs.some(l => /company records moved to the one company key \(R-4\.3-04\): \d+ moved, \d+ joined/.test(l)), logs.join(' | '));
  const again = b.rekeyCompanies({ log: () => { } });
  check('re-keying on load: a second load changes nothing', again.moved === 0 && again.joined === 0, JSON.stringify(again));
  b.db?.close(); fs.rmSync(dir4, { recursive: true, force: true });
  // the proof for a descriptor word: the same careers board joins "Shieldly AI" and "Shieldly"; without it they stay two
  const dir5 = path.join(os.tmpdir(), `lookout-test-proof-${process.pid}`); fs.rmSync(dir5, { recursive: true, force: true });
  const c = new Store(dir5); await c.load();
  const add = (company, url, title) => c.ingest({ source: 'ats', title, company, url, location: 'Austin, TX', description: 'Rust and Go. '.repeat(25), postedAt: new Date().toISOString(), precision: 'minute' });
  add('Shieldly AI', 'https://job-boards.greenhouse.io/shieldly/jobs/1', 'Backend Engineer'); add('Shieldly', 'https://job-boards.greenhouse.io/shieldly/jobs/2', 'Frontend Engineer');
  add('Gamma Labs', 'https://jobs.lever.co/gammalabs/1', 'Backend Engineer'); add('Gamma', 'https://jobs.lever.co/gamma-other/2', 'Frontend Engineer');
  const al = c.learnCompanyAliases();
  check('proof (R-4.3-04 step 2): two names seen on the same careers board are joined; the same pattern on two boards stays two', al.shieldlyai === 'shieldly' && D.normCompany('Shieldly AI') === D.normCompany('Shieldly') && !al.gammalabs && D.normCompany('Gamma Labs') !== D.normCompany('Gamma'), JSON.stringify(al));
  F.setCompanyAliases({}); c.db?.close(); fs.rmSync(dir5, { recursive: true, force: true });
}

// An agent's "nothing found" must follow a search (src/reputation.mjs save_reputation)
{
  const R = await import('../src/reputation.mjs'); const { normCompany } = await import('../src/dedupe.mjs');
  const S = { settings: {}, jobs: [], reputation: {} };
  const svc = R.reputationService({ S, store: { touch() { }, company() { return undefined; }, closed: new Map() }, normCompany, broadcast() { }, log() { }, agent: () => null, runner: { settings: () => ({}), programName: () => 'Claude Code', check: () => '' } });
  let e1 = null; try { svc.tools.save_reputation({ company: 'Northwind', good: [], bad: [], pay: [], read: [], nothingFound: true }, null, { client: 'claude-code' }); } catch (e) { e1 = e.message; }
  check('reputation: an agent\'s "nothing found" with no search in read is refused, telling it to search each site first, or to say it cannot search', /names no search/.test(e1 || '') && /Glassdoor/.test(e1) && /couldNotSearch/.test(e1) && !S.reputation.northwind?.result, e1);
  let e2 = null; try { svc.tools.save_reputation({ company: 'Northwind', good: [], bad: [], pay: [], read: [{ name: 'x', url: 'https://hn.example/1', via: 'lookout' }], nothingFound: true }, null, { client: 'claude-code' }); } catch (e) { e2 = e.message; }
  check('reputation: pages Lookout itself read do not count as the agent\'s search', /names no search/.test(e2 || ''));
  const ok = svc.tools.save_reputation({ company: 'Northwind', good: [], bad: [], pay: [], read: [{ name: 'Glassdoor: Northwind reviews', url: 'https://www.glassdoor.co.in/Search/results.htm?keyword=Northwind', via: 'search' }], nothingFound: true }, null, { client: 'claude-code' });
  check('reputation: "nothing found" after a listed search is saved', ok.saved && ok.nothingFound && S.reputation.northwind?.result?.nothingFound === true);
  let e3 = null; try { svc.tools.save_reputation({ company: 'Lumen', good: [], bad: [], pay: [], read: [], couldNotSearch: true }, null, { client: 'claude-code' }); } catch (e) { e3 = e.message; }
  const cn = svc.tools.save_reputation({ company: 'Lumen', good: [], bad: [], pay: [], read: [], couldNotSearch: true, reason: 'I have no web search tool in this session.' }, null, { client: 'claude-code' });
  const view = svc.viewOf('Lumen');
  check('reputation: an agent with no web search says so with a reason, and the person is shown that nothing was looked up', /give reason/.test(e3 || '') && cn.couldNotSearch && view.state === 'none' && view.result.couldNotSearch?.reason === 'I have no web search tool in this session.', JSON.stringify(view.result?.couldNotSearch));
  check('reputation: the standard prompt asks for a search on each named site before answering, and for every search to be listed in read', /Search before you answer/.test(R.REPUTATION_SYSTEM) && /Glassdoor, AmbitionBox, Indeed, Blind, Reddit and Hacker News/.test(R.REPUTATION_SYSTEM) && /list every search you ran/.test(R.REPUTATION_SYSTEM));
}

// The CV an agent makes (src/cv.mjs): entries, links, section order; and a person's own template (src/cvtemplate.mjs)
{
  const CV = await import('../src/cv.mjs'); const TP = await import('../src/cvtemplate.mjs');
  const P = { name: 'Ada Madeup', email: 'ada.madeup@example.com', phone: '+44 7700 900123', github: 'https://github.example/ada-madeup', linkedin: 'https://linkedin.example/in/ada-madeup', portfolio: 'https://ada.example', otherLinks: ['https://tidepool.example/'],
    skills: ['Python', 'SQL', 'React', 'Docker', 'Go'], yearsExp: 0, gradYear: 2099, country: 'United Kingdom',
    experience: ['Software Engineering Intern, Quillfeather Labs (May 2025 - Jul 2025): built a Python service loading 2 million rows a day into PostgreSQL'],
    projects: ['Tidepool (2026) · Go, React; a tide-chart app used by 40 sailors', 'Campus Market (2026) · FastAPI, React, Docker; used by 300 students'],
    education: ['B.Tech Computer Science, Example Institute, 2023-2027'] };
  const SECS = [
    { heading: 'Skills', lines: [{ text: 'Languages: Python, SQL, Go', from: 'skills' }, { text: 'Frameworks: React', from: 'skills' }] },
    { heading: 'Projects', groups: [{ title: 'Tidepool', from: 'projects:0', detail: 'Go, React', dates: '2026', link: 'https://tidepool.example/' }], lines: [{ text: 'A tide-chart app used by 40 sailors', from: 'projects:0', group: 'Tidepool' }] },
    { heading: 'Experience', groups: [{ title: 'Software Engineering Intern', from: 'experience:0', detail: 'Quillfeather Labs', dates: 'May 2025 - Jul 2025' }], lines: [{ text: 'Built a Python service loading 2 million rows a day into PostgreSQL', from: 'experience:0', group: 'Software Engineering Intern' }] },
    { heading: 'Education', lines: [{ text: 'B.Tech Computer Science, Example Institute, 2023-2027', from: 'education:0' }] },
    { heading: 'Awards', lines: [{ text: 'Not on the profile at all, a prize', from: 'projects:0' }] }];
  // the résumé the person imported counts beside the profile (the person's words: "from my profile and from the original
  // resume"): each entry's own part for that entry only, and a part that is no entry under "resume"
  {
    const R = ['Ada Madeup', '+44 7700 900123 | ada.madeup@example.com', 'PROJECTS', 'Tide pool | Website 2026', 'Go, React', '• Cut tide look-ups from 900 ms to 40 ms by caching harbour tables on the phone.', '• Drew charts offline for 12 harbours.',
      'Lanternfish: Night Dive Planner | Website 2025', 'Rust, SQLite', '• Planned 75 night dives with a decompression model in Rust.', 'Campus Market 2026', '• Moved checkout to a queue, so 300 students could order at once.',
      'INTERNSHIP', 'Software Engineering Intern, Quillfeather Labs May 2025 – Jul 2025', '• Wrote replay tests that caught 14 loader faults before release.', 'PUBLICATIONS', 'Counting Limpets With Small Models | Paper 2026', '• Evaluated 3 models on 9,000 shoreline photographs.'].join('\n');
    const ents = CV.profileEntries(P); const parts = CV.resumeParts(R, ents);
    check('cv, résumé: cut into each entry\'s own part (a name set differently is still found) and the parts that are no entry of the profile', /900 ms to 40 ms/.test(parts.of.get('projects:0')) && !/Rust/.test(parts.of.get('projects:0')) && /queue/.test(parts.of.get('projects:1')) && /14 loader faults/.test(parts.of.get('experience:0'))
      && parts.loose.map(x => x.title.split(/[:|]/)[0].trim()).join() === 'Lanternfish,Counting Limpets With Small Models' && ![...parts.of.values(), ...parts.loose.map(x => x.text)].some(t => /7700|example\.com/.test(t)), JSON.stringify([[...parts.of], parts.loose.map(x => x.title)]));
    const two = CV.resumeParts(['EXPERIENCE', 'Quillfeather Labs, London', 'Software Engineering Intern   May 2025 - Jul 2025', '• Wrote replay tests.', 'Northwind Harbour, Leeds', 'Barista   Jun 2023 - Aug 2024', '• Opened the shop alone.'].join('\n'), ents);
    check('cv, résumé: a job whose employer and title stand on two lines is found, and the next job is not taken for its part', /replay tests/.test(two.of.get('experience:0')) && !/Barista|shop/.test(two.of.get('experience:0')) && two.loose.length === 1 && /shop alone/.test(two.loose[0].text), JSON.stringify([[...two.of], two.loose]));
    const line = (text, from, opt = { resume: R }) => CV.checkCv({ sections: [{ heading: 'Projects', lines: [{ text, from }] }] }, P, opt).sections[0].lines[0];
    const good = line('Cut tide look-ups from 900 ms to 40 ms by caching harbour tables', 'projects:0');
    check('cv, résumé: a line that holds in its entry\'s part of the résumé is traced and says so; without the résumé it is not', good.status === 'traced' && good.from === 'projects:0' && /^From your résumé: Projects, Tidepool/.test(good.why) && line('Cut tide look-ups from 900 ms to 40 ms by caching harbour tables', 'projects:0', {}).status === 'flagged', good.why);
    check('cv, résumé: another project\'s facts, a changed number and a made-up result are still flagged', line('Cut tide look-ups from 900 ms to 40 ms by caching harbour tables', 'projects:1').status === 'flagged' && line('Cut tide look-ups from 900 ms to 20 ms by caching harbour tables', 'projects:0').status === 'flagged' && line('Won a national award for harbour safety research', 'projects:0').status === 'flagged' && line('Planned 75 night dives with a decompression model in Rust', 'projects:0').status === 'flagged');
    check('cv: skills may not be called coursework or a certificate', line('Coursework: Python, SQL', 'skills').status === 'flagged' && line('Coursework: Python, SQL, Docker', 'education:0').status === 'flagged' && line('Languages: Python, SQL', 'skills').status === 'traced');
    const pub = line('Evaluated 3 models on 9,000 shoreline photographs', 'resume');
    check('cv, résumé: a part that is no entry is named "resume", and must hold in one part', pub.status === 'traced' && pub.from === 'resume' && /Counting Limpets/.test(pub.why) && line('Evaluated 3 models with a decompression model in Rust on 9,000 night dives', 'resume').status === 'flagged', pub.why);
    const secs = [{ heading: 'Projects', groups: [{ title: 'Tidepool', from: 'projects:0', detail: 'Go, React', dates: '2026' }, { title: 'Campus Market', from: 'projects:1', dates: '2026' }], lines: [{ text: 'Built with Go, React', from: 'projects:0', group: 'Tidepool' }, { text: 'Moved checkout to a queue, so 300 students could order at once', from: 'projects:1', group: 'Campus Market' }] },
      { heading: 'Experience', groups: [{ title: 'Software Engineering Intern', from: 'experience:0', detail: 'Quillfeather Labs', dates: 'May 2025 - Jul 2025' }], lines: [{ text: 'Software Engineering Intern, Quillfeather Labs (2 months)', from: 'experience:0', group: 'Software Engineering Intern' }] },
      { heading: 'Publications', groups: [{ title: 'Counting Limpets With Small Models', from: 'resume', dates: '2026' }], lines: [{ text: 'Evaluated 3 models on 9,000 shoreline photographs', from: 'resume', group: 'Counting Limpets With Small Models' }] }];
    const st = CV.cvStructure({ sections: secs }, P, CV.checkCv({ sections: secs }, P, { resume: R }).sections, { resume: R }); const page = CV.cvPage({ sections: st.sections }, { contact: { name: 'Ada Madeup' } });
    check('cv: a line that only repeats its entry\'s heading is left out and said; the entry itself still prints, and so does one from the résumé', st.sections[0].lines.length === 1 && st.sections[1].lines.length === 0 && st.problems.filter(x => /only repeated the entry/.test(x)).length === 2 && !/Built with Go/.test(page) && /<b>Software Engineering Intern<\/b>, Quillfeather Labs/.test(page) && /<b>Counting Limpets With Small Models<\/b>/.test(page), JSON.stringify([st.problems, st.sections.map(s => s.lines.length)]));
  }
  const save = (extra = {}, secs = SECS) => { const r = CV.checkCv({ sections: secs }, P); return { r, st: CV.cvStructure({ sections: secs, ...extra }, P, r.sections) }; };
  const ok = save();
  check('cv: a labelled skills line ("Languages: Python, SQL, Go") traces to the profile, and each section gets its kind', ok.r.sections[0].lines.every(l => l.status === 'traced') && ok.r.sections.map(s => s.kind).join() === 'skills,projects,experience,education,other', JSON.stringify(ok.r.sections.map(s => [s.kind, s.lines.map(l => l.status)])));
  check('cv: entries traced to the profile are kept with their lines, and a project\'s own link that is on the profile stays beside it', !ok.st.reject.length && ok.st.sections[1].groups[0].link === 'https://tidepool.example/' && ok.st.sections[2].groups[0].from === 'experience:0' && ok.st.sections[1].lines[0].group === 'Tidepool', JSON.stringify(ok.st.reject.concat(ok.st.problems)));
  const four = save({ header_links: ['linkedin', 'github', 'site', 'https://tidepool.example/'] });
  check('cv: more than three header links is refused, and so is a project\'s page in the header', four.st.reject.some(x => /at most three links/.test(x)) && four.st.reject.some(x => /never a project's page/.test(x)), four.st.reject.join(' | '));
  const kinds = save({ header_links: ['https://linkedin.example/in/ada-madeup', 'github'] });
  check('cv: header links given as the person\'s own addresses or as kinds are kept as kinds (linkedin, github)', !kinds.st.reject.length && kinds.st.header.join() === 'linkedin,github', JSON.stringify(kinds.st));
  const twice = save({}, SECS.map(s => (s.heading === 'Projects' ? { ...s, groups: [{ ...s.groups[0], link: 'https://github.example/ada-madeup' }] } : s)));
  check('cv: a link given twice (the GitHub in the header, again on a project) is refused', twice.st.reject.some(x => /given twice/.test(x)), twice.st.reject.join(' | '));
  const inline = save({}, [{ heading: 'Projects', lines: [{ text: 'Tidepool, a tide-chart app: https://tidepool.example/', from: 'projects:0' }] }]);
  const inline2 = save({}, [{ heading: 'Projects', lines: [{ text: 'Tidepool at tidepool.example/app for 40 sailors', from: 'projects:0' }] }]);
  const notLink = save({}, [{ heading: 'Skills', lines: [{ text: 'Frameworks: React', from: 'skills' }] }, { heading: 'Projects', lines: [{ text: 'Built with ASP.NET/Blazor and Node.js', from: 'projects:0' }] }]);
  check('cv: a link written into a line is refused (with or without http), and "ASP.NET/Blazor" or "Node.js" is not a link', inline.st.reject.some(x => /holds a link/.test(x)) && inline2.st.reject.some(x => /holds a link/.test(x)) && !notLink.st.reject.length, notLink.st.reject.join(' | '));
  const stray = save({}, SECS.map(s => (s.heading === 'Projects' ? { ...s, groups: [{ ...s.groups[0], link: 'https://elsewhere.example/x' }, { title: 'Moonbase Rocket', from: 'projects:1' }] } : s)));
  check('cv: a project link not on the profile, and an entry not on the profile, are left out and said (not refused)', !stray.st.reject.length && stray.st.sections[1].groups.length === 1 && stray.st.sections[1].groups[0].link === '' && stray.st.problems.some(x => /not on the profile, so it is left out/.test(x)) && stray.st.problems.some(x => /Moonbase Rocket/.test(x)), stray.st.problems.join(' | '));

  // the page: order, header, links
  const cv = { sections: ok.st.sections };
  const contact = { name: P.name, email: P.email, phone: P.phone, place: P.country, github: P.github, linkedin: P.linkedin, portfolio: P.portfolio, otherLinks: P.otherLinks };
  const at = (h, words) => words.map(w => h.indexOf(`>${w}</h2>`));
  // the headline on a CV: only for a role whose kind of work it names
  const MOB = 'Android Developer and API Engineer'; const on = (h, k) => CV.headlineFor(h, { specialty: k }) === h;
  check('CV: a headline that names other work is left off: a mobile and backend one is on mobile, backend, full-stack and general software roles, not on machine learning or security ones', ['Mobile', 'Backend', 'Full-stack', 'Software Engineering'].every(k => on(MOB, k)) && ['AI / ML', 'Security', 'Data Analytics'].every(k => CV.headlineFor(MOB, { specialty: k }) === ''), CV.headlineKinds(MOB).join());
  check('CV: a headline that names no kind of work is on every CV, and so is any headline when the role has no kind', on('Computer science student', 'AI / ML') && on('Final-year undergraduate', 'Security') && on(MOB, '') && CV.headlineFor('', { specialty: 'Mobile' }) === '');
  // the cover letter as a page
  const lt = CV.letterHtml('Dear Acme team,\n\nI built <b>two</b> services.\nBoth run.\n\nRegards,\nSam Example', { contact: { name: 'Sam Example', email: 'sam@example.com', github: 'https://github.com/sam-example' }, role: { company: 'Acme' } });
  check('cover letter page: the name, the contact details the person shows, each paragraph and line kept, nothing in the text read as HTML', /<h1>Sam Example<\/h1>/.test(lt) && /<span>sam@example\.com<\/span><span>github\.com\/sam-example<\/span>/.test(lt) && (lt.match(/<p>/g) || []).length === 3 && /&lt;b&gt;two&lt;\/b&gt; services\.<br>Both run\./.test(lt) && /Regards,<br>Sam Example/.test(lt));
  check('cover letter: "[Your name]" becomes the name; a letter with something still to fill in is known', CV.letterText('Regards,\n[Your name]', 'Sam Example') === 'Regards,\nSam Example' && CV.letterText('[Your name]', '') === '[Your name]' && CV.letterOpen('Dear [hiring manager],') && !CV.letterOpen('Dear Acme team, I know C and arr[0].'));
  const early = CV.cvPage(cv, { contact, early: true, role: { company: 'Northwind', skills: [{ name: 'Go' }] } });
  const later = CV.cvPage(cv, { contact, early: false });
  const e1 = at(early, ['Education', 'Experience', 'Projects', 'Skills']); const l1 = at(later, ['Experience', 'Projects', 'Education', 'Skills']);
  check('cv page: a student or someone with under two years gets Education, Experience, Projects, Skills; others Experience first', e1.every((v, i) => v > 0 && (i === 0 || v > e1[i - 1])) && l1.every((v, i) => v > 0 && (i === 0 || v > l1[i - 1])), `${e1} | ${l1}`);
  check('cv page: a section with nothing on the PDF (only an untraced line) is left out', !/>Awards</.test(early));
  const header = early.match(/<header>[\s\S]*?<\/header>/)[0];
  check('cv page: the header has one contact line (email, phone, country) and exactly three links (LinkedIn, GitHub, own site), never a project\'s or another link', (header.match(/<a /g) || []).length === 3 && header.includes('linkedin.example/in/ada-madeup') && header.includes('github.example/ada-madeup') && header.includes('ada.example') && !header.includes('tidepool') && header.includes(P.email) && header.includes('United Kingdom'), header.slice(0, 400));
  check('cv page: a project\'s link is beside its name, once', (early.match(/tidepool\.example/g) || []).length === 2 /* href and its text */ && /<b>Tidepool<\/b>[^]*?<a href="https:\/\/tidepool\.example\/">tidepool\.example<\/a>/.test(early));
  check('cv page: the skills the posting names come first in their row', /<b>Languages:<\/b> Go, Python, SQL/.test(early), early.match(/<p class="sk">[^]*?<\/p>/)?.[0]);
  check('cv page: with no contact details, no name, contact line or links', !/<h1>|class="contact"/.test(CV.cvPage(cv, { contact: null })));
  check('cv page: Lookout\'s own look: capitals, bold headings with a rule, round bullets, sans-serif; single column, no tables or images', /text-transform:uppercase/.test(early) && /border-bottom:\.75pt solid #000/.test(early) && /list-style-type:"•  "/.test(early) && /font-family:Arial/.test(early) && !/<table|<img|column-count|grid-template/.test(early));
  check('cv: a student is early career; five years out of a 2018 degree is not', CV.isEarlyCareer({ yearsExp: 0 }) && CV.isEarlyCareer({ yearsExp: 1.5, gradYear: 2020 }) && !CV.isEarlyCareer({ yearsExp: 5, gradYear: 2018 }));
  let fitFn = null; try { fitFn = new Function(`return (${CV.CV_FIT})`)(); } catch { }
  check('cv: the one-page fitting is a function the page can run, never below 9.5 pt type', typeof fitFn === 'function' && /--fs:9\.5pt/.test(early) && !/--fs:[0-8](?:\.\d)?pt/.test(early) && /level < 4/.test(CV.CV_FIT));

  // a template: a Word file built here (stored zip), its layout read by rules
  const zipOf = files => {
    const parts = []; const central = []; let off = 0;
    for (const [name, text] of Object.entries(files)) {
      const n = Buffer.from(name); const d = Buffer.from(text, 'utf8');
      const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(n.length, 26);
      const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
      parts.push(h, n, d); central.push(c, n); off += 30 + n.length + d.length;
    }
    const cd = Buffer.concat(central); const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Object.keys(files).length, 8); e.writeUInt16LE(Object.keys(files).length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
    return Buffer.concat([...parts, cd, e]);
  };
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const para = t => `<w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
  const headP = t => `<w:p><w:pPr><w:pStyle w:val="Heading1"/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="000000"/></w:pBdr></w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`;
  const item = t => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`;
  const docx = zipOf({
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    'word/document.xml': `<?xml version="1.0"?><w:document ${W}><w:body>
<w:p><w:r><w:rPr><w:b/><w:sz w:val="40"/></w:rPr><w:t>Sam Template</w:t></w:r></w:p>
<w:p><w:r><w:t xml:space="preserve">sam.template@example.com | +44 7700 900456 | </w:t></w:r><w:hyperlink r:id="rId5"><w:r><w:t>LinkedIn</w:t></w:r></w:hyperlink></w:p>
${headP('Projects')}${para('Lighthouse Mapper | Rust, Svelte')}${item('Charted 120 coastal lights from open data for a sailing club')}${item('Cut map load time from four seconds to one')}
${headP('Education')}${para('BSc Computing, Example University, 2022-2025')}
${headP('Work History')}${para('Junior Developer, Example Harbour Ltd, 2025-2026')}${item('Kept the booking site running for 3,000 members')}
${headP('Technical Skills')}${para('Languages: Rust, TypeScript, SQL')}
<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="720" w:right="1080" w:bottom="720" w:left="1080"/></w:sectPr></w:body></w:document>`,
    'word/styles.xml': `<?xml version="1.0"?><w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/><w:sz w:val="21"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:caps/><w:color w:val="1F4E79"/><w:sz w:val="24"/></w:rPr></w:style></w:styles>`,
    'word/numbering.xml': `<?xml version="1.0"?><w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="–"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
    'word/_rels/document.xml.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://www.linkedin.com/in/sam-template" TargetMode="External"/></Relationships>',
  });
  const tr = TP.readTemplate(docx, 'my-cv.docx'); const L = tr.layout;
  check('template: a Word file\'s sections are read in order with their own names and kinds', L.sections.map(s => s.kind).join() === 'projects,education,experience,skills' && L.sections.map(s => s.name).join() === 'PROJECTS,EDUCATION,WORK HISTORY,TECHNICAL SKILLS', JSON.stringify(L.sections));
  check('template: its headings\' look (capitals, bold, a rule under them), its dash bullets, serif type, one column, and only LinkedIn in its header', L.heading.caps && L.heading.bold && L.heading.rule && L.bullet === 'dash' && L.font === 'serif' && L.oneColumn && L.headerLinks.join() === 'linkedin', JSON.stringify(L));
  const pageT = CV.cvPage(cv, { contact, early: true, template: L });
  const t1 = at(pageT, ['PROJECTS', 'EDUCATION', 'WORK HISTORY', 'TECHNICAL SKILLS']);
  const headerT = pageT.match(/<header>[\s\S]*?<\/header>/)[0];
  check('template: the CV follows it: its section order and names, dash bullets, serif type, and only the header links it shows', t1.every((v, i) => v > 0 && (i === 0 || v > t1[i - 1])) && /list-style-type:"–  "/.test(pageT) && /font-family:Georgia/.test(pageT) && (headerT.match(/<a /g) || []).length === 1 && headerT.includes('linkedin.example'), `${t1} | ${headerT.slice(0, 300)}`);
  const noCaps = CV.cvPage(cv, { contact, template: { ...L, heading: { caps: false, bold: false, rule: false }, bullet: 'none' } });
  check('template: headings not in capitals, not bold, with no rule, and no bullets, are followed too', !/text-transform:uppercase/.test(noCaps) && /font-weight:400/.test(noCaps) && !/border-bottom:\.75pt/.test(noCaps) && /list-style-type:none/.test(noCaps));
  check('template: its text is kept as it is (no masking)', /sam\.template@example\.com/.test(tr.text) && /Sam Template/.test(tr.text) && /Lighthouse Mapper/.test(tr.text) && !('templateText' in TP));
  const F = tr.facts || {};
  check('template: a Word file\'s settings are measured: A4, its margins, columns, body and heading fonts and sizes, colours', F.page?.size === 'A4' && F.marginsPt?.leftPt === 54 && F.marginsPt.topPt === 36 && F.columns?.count === 1 && F.fonts?.body === 'Georgia' && F.sizesPt?.body === 10.5 && F.sizesPt.heading1 === 12 && F.colors?.includes('#1f4e79'), JSON.stringify(F));
  check('template: the layout in plain words', /Sections: PROJECTS, EDUCATION, WORK HISTORY, TECHNICAL SKILLS\./.test(TP.describeLayout(L)) && /Dashes\./.test(TP.describeLayout(L)) && /Serif type\./.test(TP.describeLayout(L)) && /Header links: LinkedIn\./.test(TP.describeLayout(L)), TP.describeLayout(L));
  let bad = ''; try { TP.readTemplate(Buffer.from('just some text, not a document'), 'cv.txt'); } catch (e) { bad = e.message; }
  check('template: only a PDF or a Word file is taken', /PDF or a Word/.test(bad), bad);
  check('template: list signs are read as what they show (Word\'s Symbol bullet, a dash, an arrow, Wingdings square)', TP.markKind('\uF0B7') === 'dot' && TP.markKind('–') === 'dash' && TP.markKind('➢') === 'arrow' && TP.markKind('\uF0A7') === 'square' && TP.markKind('o') === 'circle');

  // the person's choices for the top of their CV, and the city
  const repeated = CV.cvContact({ ...P, portfolio: `${P.github}/` }); const siteOnly = CV.cvContact({ ...P, portfolio: P.github, cvShow: { github: false } });
  check('cv: a personal site that is the GitHub address is printed once', repeated.github === P.github && repeated.portfolio === '' && siteOnly.github === '' && siteOnly.portfolio === P.github, JSON.stringify([repeated, siteOnly]));
  const chosen = CV.cvContact({ ...P, city: 'Leeds', cvShow: { phone: false, github: false } });
  const headC = CV.cvPage(cv, { contact: chosen, early: true }).match(/<header>[\s\S]*?<\/header>/)[0];
  check('cv: On my CV, show: a switched-off phone and GitHub stay off the header; Location prints "City, Country"; everything else is on by default', chosen.phone === '' && chosen.github === '' && chosen.email === P.email && chosen.place === 'Leeds, United Kingdom' && !headC.includes('7700 900123') && !headC.includes('github.example') && headC.includes('Leeds, United Kingdom') && headC.includes('linkedin.example') && CV.cvContact(P).phone === P.phone && CV.cvContact({ ...P, cvShow: { location: false } }).place === '', headC.slice(0, 300));

  // an agent's own layout (src/cvlayout.mjs): slots, refusals, filling
  const LY = await import('../src/cvlayout.mjs');
  const ids = { lines: new Set(ok.st.sections.flatMap(s => s.lines.map(l => l.id))), entries: new Set(ok.st.sections.flatMap(s => (s.groups || []).map(g => g.id))) };
  check('layout: every saved line and entry has a slot id by its place ("2.1", "2.g1")', [...ids.lines].join() === '1.1,1.2,2.1,3.1,4.1,5.1' && [...ids.entries].join() === '2.g1,3.g1', [...ids.lines, ...ids.entries].join());
  const good = `<html><head><style>@page{size:A4;margin:12mm}body{font-family:Calibri,sans-serif;color:#222}.band{background:url(data:image/png;base64,iVBORw0KGgo=) #0b3d91;color:#fff;columns:2}</style></head><body>
<div class="band"><h1 data-field="name"></h1><span data-field="email"></span> | <span data-field="phone"></span> | <a data-field="link:github"></a></div>
<h2>Projects</h2><table><tr><td><b data-entry="2.g1/title"></b> · <i data-entry="2.g1/detail"></i></td><td data-entry="2.g1/dates"></td><td><a data-entry="2.g1/link"></a></td></tr></table><ul><li data-line="2.1"></li></ul>
<h2>Work History</h2><ul><li data-line="3.1"></li><li data-line="5.1"></li></ul><p>Email: <span data-field="email"></span></p><img src="data:image/png;base64,iVBORw0KGgo=" alt=""></body></html>`;
  const g1 = LY.checkLayout(good, { ids, headings: ok.st.sections.map(s => s.heading) });
  check('layout: a page with colours, a band, columns, a table and a data: picture, with every fact in a slot, is accepted', g1.errors.length === 0 && g1.slots.lines.join() === '2.1,3.1,5.1', g1.errors.join(' | '));
  const lines = new Map(ok.st.sections.flatMap(s => s.lines.filter(l => l.status !== 'flagged').map(l => [l.id, l.text])));
  const entries = new Map(ok.st.sections.flatMap(s => (s.groups || []).map(g => [g.id, g])));
  const filled = LY.fillLayout(g1.tree, { lines, entries, fields: { name: 'Ada Madeup', email: P.email, phone: '', 'link:github': P.github }, title: 'Ada Madeup · Northwind' });
  check('layout: Lookout fills the slots from the saved lines, entries and chosen header; a link slot on <a> gets its address from the profile', filled.html.includes('<h1 data-field="name">Ada Madeup</h1>') && filled.html.includes('A tide-chart app used by 40 sailors') && /<a data-entry="2\.g1\/link" href="https:\/\/tidepool\.example\/">tidepool\.example<\/a>/.test(filled.html) && /<a data-field="link:github" href="https:\/\/github\.example\/ada-madeup">github\.example\/ada-madeup<\/a>/.test(filled.html), filled.html.slice(0, 600));
  check('layout: a line that is not on the profile (flagged) and an empty field (a phone switched off) are taken out, and the list item left empty with them', !filled.html.includes('a prize') && !filled.html.includes('data-line="5.1"') && !/<li><\/li>/.test(filled.html) && !filled.html.includes('data-field="phone"') && filled.empty.includes('5.1') && filled.empty.includes('phone'));
  check('layout: the page printed has Lookout\'s charset and title first, then the agent\'s own CSS', /^<!doctype html><html><head><meta charset="utf-8"><title>Ada Madeup · Northwind<\/title>/.test(filled.html) && filled.html.indexOf('@page{size:A4}') < filled.html.indexOf('@page{size:A4;margin:12mm}'));
  const refused = (h, re) => { const r = LY.checkLayout(h, { ids, headings: ['Projects'] }); return r.errors.some(e => re.test(e)); };
  check('layout: text outside a slot is refused; section headings, labels (Email, LinkedIn...) and separators are not', refused('<p>Led a team of four</p>', /text outside a slot: "Led a team of four"/) && !LY.checkLayout('<h2>Projects</h2><h2>Work Experience</h2><p>Email: <span data-field="email"></span> | LinkedIn: <a data-field="link:linkedin"></a></p>', { ids, headings: ['Projects'] }).errors.length, LY.checkLayout('<h2>Projects</h2><h2>Work Experience</h2><p>Email: <span data-field="email"></span> | LinkedIn: <a data-field="link:linkedin"></a></p>', { ids, headings: ['Projects'] }).errors.join(' | '));
  check('layout: scripts, frames, forms, SVG and objects are refused', ['<script>x()</script>', '<iframe></iframe>', '<form><input></form>', '<svg><circle/></svg>', '<object></object>', '<embed>', '<link rel="stylesheet" href="x.css">', '<base href="https://x.example/">'].every(h => refused(h, /is not allowed in a CV layout/)));
  check('layout: event attributes, script addresses and a link written by hand are refused', refused('<p onclick="x()" data-line="2.1"></p>', /no event attributes/) && refused('<p style="background:url(javascript:alert(1))" data-line="2.1"></p>', /runs code|not allowed/) && refused('<a href="https://x.example" data-line="2.1"></a>', /never written by hand/));
  check('layout: nothing is fetched: no remote or file stylesheets, fonts or pictures, no @import; data: pictures over 400 KB are refused', refused('<style>@import "https://x.example/a.css";</style>', /@import/) && refused('<style>body{background:url(https://x.example/a.png)}</style>', /url\(https:\/\/x\.example/) && refused('<style>@font-face{font-family:A;src:url(file:///C:/a.ttf)}</style>', /not allowed/) && refused('<img src="https://x.example/me.jpg">', /data: image/) && refused('<img src="file:///C:/me.jpg">', /data: image/) && refused(`<img src="data:image/png;base64,${'A'.repeat(410e3)}">`, /larger than 400 KB/) && refused('<meta http-equiv="refresh" content="0;url=https://x.example">', /charset/));
  check('layout: a slot for a line or entry the CV does not have, or a line placed twice, is refused', refused('<p data-line="9.9"></p>', /not a line of this CV/) && refused('<p data-entry="2.g7/title"></p>', /not an entry/) && refused('<p data-line="2.1"></p><p data-line="2.1"></p>', /placed twice/) && refused('<p data-field="password"></p>', /is not one of/));
  // who chooses what goes on a tailored CV (src/cvpicks.mjs)
  const PK = await import('../src/cvpicks.mjs');
  const PP = { ...P, cvChooser: 'assist', otherLinks: ['https://tidepool.example/', 'https://kaggle.example/ada'], scan: { github: { repos: [{ name: 'campus-market', url: 'https://github.example/ada-madeup/campus-market', description: 'A market for students', languages: { Python: 900, TypeScript: 400 }, topics: ['fastapi'], stars: 3, evidence: [{ skill: 'FastAPI' }] }] } } };
  const items = PK.profileItems(PP);
  check('picks: each project gets its name, stack and own links (written in it, among the person\'s links, or a scanned repository named like it)', items.projects[0].name === 'Tidepool' && items.projects[0].stack === 'Go, React' && items.projects[0].links.join() === 'https://tidepool.example/' && items.projects[1].name === 'Campus Market' && items.projects[1].links.includes('https://github.example/ada-madeup/campus-market') && !items.projects[1].links.some(u => /kaggle/.test(u)), JSON.stringify(items.projects));
  const scanned = PK.scanFor(PP, items.projects[1].text, items.projects[1].links);
  check('picks: what the link scan found about a project goes with it (repository, description, languages)', scanned.length === 1 && scanned[0].repository === 'campus-market' && scanned[0].languages.join() === 'Python,TypeScript' && scanned[0].skillsSeen.includes('FastAPI'), JSON.stringify(scanned));
  const def = PK.resolvePicks(PP, null);
  check('picks: a role starts from the profile\'s own choice (here Agent assists), everything on the profile picked', def.mode === 'assist' && def.defaultMode === 'assist' && def.picked.projects.join() === 'projects:0,projects:1' && def.picked.experience.join() === 'experience:0' && !def.skillsOff.length && PK.resolvePicks({ ...PP, cvChooser: undefined }, null).mode === 'agent');
  const store = PK.cleanPicks({ mode: 'you', off: { projects: [P.projects[1]], skills: ['Docker'], bogus: ['x'] }, junk: 1 });
  const you = PK.resolvePicks(PP, store);
  check('picks: a role\'s own choice and what was taken off are kept by text, so an entry added later is picked too', you.mode === 'you' && you.picked.projects.join() === 'projects:0' && you.skillsOff.join() === 'Docker' && !('bogus' in store.off) && PK.resolvePicks({ ...PP, projects: ['New Thing (2027) · Rust', ...P.projects] }, store).picked.projects.join() === 'projects:0,projects:1');
  const secsOf = list => CV.checkCv({ sections: list }, PP).sections;
  const sTide = { heading: 'Projects', lines: [{ text: 'A tide-chart app used by 40 sailors', from: 'projects:0' }] };
  const sMarket = { heading: 'Projects', lines: [{ text: 'A second-hand market used by 300 students', from: 'projects:1' }] };
  const sExp = SECS[2], sEdu = SECS[3];
  const r1 = PK.checkPicks(you, secsOf([sTide, sExp]));
  const r2 = PK.checkPicks(you, secsOf([sTide, sMarket, sExp, sEdu]));
  const r3 = PK.checkPicks(you, secsOf([sTide, sExp, sEdu, { heading: 'Skills', lines: [{ text: 'Tools: Docker, Git', from: 'skills' }] }]));
  const r4 = PK.checkPicks(you, secsOf([sTide, sExp, sEdu, { heading: 'Skills', lines: [{ text: 'Languages: Python, Go', from: 'skills' }] }]));
  check('You decide: a CV that leaves out a picked item, adds an unpicked project, or shows a skill taken off is refused, naming them; the exact picks pass', r1.reject.some(x => /picked items are missing: education "B.Tech Computer Science, Example Institute, 2023-2027"/.test(x)) && r2.reject.some(x => /did not pick: project "Campus Market"/.test(x)) && r3.reject.some(x => /took these skills off for this role: Docker/.test(x)) && !r4.reject.length, JSON.stringify([r1.reject, r2.reject, r3.reject, r4.reject]));
  const assist = PK.resolvePicks(PP, PK.cleanPicks({ mode: 'assist' }));
  const a1 = PK.checkPicks(assist, secsOf([sTide, sExp, sEdu]), 'Kept the CV to the tide app.');
  const a2 = PK.checkPicks(assist, secsOf([sTide, sExp, sEdu]), 'Left out Campus Market: the posting is about mapping.');
  check('Agent assists: leaving out a suggested item is accepted only when the note names it', a1.reject.some(x => /must name each suggested item you left out.*project "Campus Market"/.test(x)) && !a2.reject.length, JSON.stringify(a1.reject));
  check('Agent decides: no check on what goes in', !PK.checkPicks(PK.resolvePicks({ ...PP, cvChooser: 'agent' }, null), secsOf([sTide])).reject.length);
  check('picks: the exact instruction for each mode', /choose what fits this posting/.test(PK.INSTRUCTION.agent) && /you may add or leave out an item, and say why in your note/.test(PK.INSTRUCTION.assist) && /include exactly these items from these sections and no others; you choose wording, order and layout only/.test(PK.INSTRUCTION.you));
  // the source résumé: kept, replaced, removed; the page gets its name and date only
  {
    const os = await import('node:os'); const path = await import('node:path');
    const dirS = fs.mkdtempSync(path.join(os.tmpdir(), 'lookout-test-source-'));
    const res = () => { const r = {}; return { r, json: (_, status, body) => { r.status = status; r.body = body; } }; };
    const svc = PK.cvSourceService({ DATA_DIR: dirS, profileId: () => 'p1', json: (resObj, status, body) => { resObj.status = status; resObj.body = body; } });
    const a = await svc.put('p1', Buffer.from('%PDF-1.4 made up'), 'ada-cv.pdf', 'Ada Madeup\nB.Sc. Computer Science', 'pdf');
    const g1 = await svc.get('p1'); const keptFirst = fs.existsSync(a.path);
    const b = await svc.put('p1', Buffer.from('Ada Madeup, pasted'), 'pasted text', 'Ada Madeup, pasted', 'text');
    const left = fs.readdirSync(path.join(dirS, 'cv-source'));
    const rr = {}; await svc.route({}, rr, 'GET', '/api/resume/source', () => true);
    check('source résumé: the imported file is kept with its text; the next import replaces it; the page gets its name and date, never its text or path', g1.path === a.path && keptFirst && g1.text.includes('B.Sc.') && !fs.existsSync(a.path) && fs.existsSync(b.path) && left.length === 2 && rr.body.source.file === 'pasted text' && !('text' in rr.body.source) && !('path' in rr.body.source), JSON.stringify([left, rr.body]));
    const rd = {}; await svc.route({}, rd, 'DELETE', '/api/resume/source', () => true);
    check('source résumé: Remove the saved file deletes it; a profile that imported before says so', rd.body.source === null && rd.body.imported === true && !fs.readdirSync(path.join(dirS, 'cv-source')).length && (await svc.get('p1')) === null);
    void res; fs.rmSync(dirS, { recursive: true, force: true });
  }
  // deleting rendered CVs of finished roles (src/cvfiles.mjs), only where the person switched it on
  {
    const CF = await import('../src/cvfiles.mjs');
    const NOW = Date.parse('2026-12-11T12:00:00Z'); const ago = d => new Date(NOW - d * 864e5).toISOString();
    const open = { company: 'Northwind', title: 'Data Intern' };
    check('finished: Rejected (Closed) is finished; Applied, Saved and no stage are not, while the posting is open', CF.roleFinished(open, { status: 'rejected' }, NOW) && !CF.roleFinished(open, { status: 'applied' }, NOW) && !CF.roleFinished(open, { status: 'saved' }, NOW) && !CF.roleFinished(open, null, NOW));
    check('finished: a posting closed 14 days ago or more is finished; closed 13 days ago it is not', CF.roleFinished({ ...open, closedAt: ago(14) }, { status: 'applied' }, NOW) && CF.roleFinished({ ...open, closedAt: ago(30) }, null, NOW) && !CF.roleFinished({ ...open, closedAt: ago(13) }, { status: 'applied' }, NOW));
    check('finished: never while the role is at Contacted or Interview, however long ago the posting closed', !CF.roleFinished({ ...open, closedAt: ago(90) }, { status: 'interview' }, NOW) && !CF.roleFinished({ ...open, closedAt: ago(90) }, { status: 'contacted' }, NOW));
    check('finished: sending an application does not finish a role (the person may need that CV in an interview)', !CF.roleFinished(open, { status: 'applied', at: ago(0) }, NOW));
    const roles = new Map([['r1', { company: 'Northwind', title: 'Data Intern', closedAt: ago(20) }], ['r2', { company: 'Bramble Code', title: 'Backend Engineer' }], ['r3', { company: 'Orbitfold', title: 'Security Engineer' }]]);
    const files = ['cv-northwind-data-intern.pdf', 'cv-northwind-data-intern-full.pdf', 'cv-northwind-data-intern-page1.png', 'cv-bramble-code-backend-engineer.pdf', 'cv-orbitfold-security-engineer.pdf', 'cv-northwind-data-intern-lead.pdf'];
    const plan = (profiles, work = [{ pid: 'p1', roleId: 'r1' }, { pid: 'p1', roleId: 'r2' }, { pid: 'p1', roleId: 'r3' }]) => CF.cleanupPlan({ profiles, work, roles, files, now: NOW }).files.sort().join();
    const p1 = (deleteOn, tracking = { r2: { status: 'rejected' }, r3: { status: 'interview' } }) => ({ id: 'p1', deleteOn, tracking });
    check('cleanup: with the switch on, a finished role\'s PDFs and page pictures go (closed 20 days, rejected), not an interviewing one\'s or another role\'s with a similar name', plan([p1(true)]) === 'cv-bramble-code-backend-engineer.pdf,cv-northwind-data-intern-full.pdf,cv-northwind-data-intern-page1.png,cv-northwind-data-intern.pdf', plan([p1(true)]));
    check('cleanup: with the switch off (the default), nothing goes', plan([p1(false)]) === '' && plan([{ id: 'p1', tracking: {} }]) === '');
    check('cleanup: a role in another profile\'s pipeline is left unless that profile\'s own switch is on and the role is finished for it too', plan([p1(true), { id: 'p2', deleteOn: false, tracking: { r2: { status: 'saved' } } }]).includes('bramble') === false && plan([p1(true), { id: 'p2', deleteOn: true, tracking: { r2: { status: 'interview' } } }]).includes('bramble') === false && plan([p1(true), { id: 'p2', deleteOn: true, tracking: { r2: { status: 'rejected' } } }]).includes('bramble'));
    // the runner, on real files, through the agent connector's own code
    const os = await import('node:os'); const path = await import('node:path'); const { agentApi } = await import('../src/agent.mjs');
    const dirC = fs.mkdtempSync(path.join(os.tmpdir(), 'lookout-test-cvfiles-')); fs.mkdirSync(path.join(dirC, 'cv')); fs.mkdirSync(path.join(dirC, 'cv-template')); fs.mkdirSync(path.join(dirC, 'cv-source'));
    for (const f of files) fs.writeFileSync(path.join(dirC, 'cv', f), Buffer.alloc(40000, 1));
    fs.writeFileSync(path.join(dirC, 'cv-template', 'p1.pdf'), 'x'); fs.writeFileSync(path.join(dirC, 'cv-source', 'p1.pdf'), 'x');
    const logs = []; const S2 = { settings: {}, tracking: { r1: { status: 'applied' }, r2: { status: 'rejected' }, r3: { status: 'interview' } }, agentWork: { 'p1|r1': { cv: { sections: [{ heading: 'X', lines: [{ text: 'kept line' }] }] } }, 'p1|r2': { cv: { sections: [] } }, 'p1|r3': { cv: { sections: [] } } } };
    const prof = { cvDelete: false };
    const ag = agentApi({ S: S2, store: { byId: roles, touch() { } }, DATA_DIR: dirC, log: (...a) => logs.push(a.join(' ')), allProfiles: () => [{ id: 'p1', open: true, profile: prof }] });
    const off = await ag.cleanupCv(NOW); prof.cvDelete = true; const on = await ag.cleanupCv(NOW);
    const left = fs.readdirSync(path.join(dirC, 'cv')).sort().join();
    check('cleanup runner: nothing while the switch is off; switched on, it deletes the finished roles\' files, logs the count and the space freed, and keeps the saved CV, the template and the source résumé', off.files === 0 && on.files === 4 && on.bytes === 160000 && left === 'cv-northwind-data-intern-lead.pdf,cv-orbitfold-security-engineer.pdf' && logs.some(l => /removed 4 rendered CV file\(s\) of 2 finished role\(s\), 156 KB freed/.test(l)) && S2.agentWork['p1|r1'].cv.sections[0].lines[0].text === 'kept line' && fs.existsSync(path.join(dirC, 'cv-template', 'p1.pdf')) && fs.existsSync(path.join(dirC, 'cv-source', 'p1.pdf')), JSON.stringify([off, on, left, logs]));
    // a taken-down role nobody saved leaves the list at once; its remembered copy still dates the closing
    const gone = { id: 'r9', company: 'Quillbank', title: 'QA Intern' }; fs.writeFileSync(path.join(dirC, 'cv', 'cv-quillbank-qa-intern.pdf'), Buffer.alloc(1000, 1));
    const closedMap = new Map([['r9', { ...gone, closedAt: ago(5) }]]); S2.agentWork['p1|r9'] = { cv: { sections: [] } }; S2.approvals = [];
    const ag2 = agentApi({ S: S2, store: { byId: roles, closed: closedMap, touch() { } }, DATA_DIR: dirC, log: () => { }, allProfiles: () => [{ id: 'p1', open: true, profile: prof }] });
    ag2.prune(new Set(roles.keys()), () => false); const early = await ag2.cleanupCv(NOW);
    closedMap.set('r9', { ...gone, closedAt: ago(15) }); const late = await ag2.cleanupCv(NOW);
    check('cleanup: a removed role\'s saved CV stays while Lookout remembers it was taken down; its PDF goes 14 days after closing, not before', S2.agentWork['p1|r9']?.cv && early.files === 0 && late.files === 1 && !fs.existsSync(path.join(dirC, 'cv', 'cv-quillbank-qa-intern.pdf')), JSON.stringify([early, late]));
    fs.rmSync(dirC, { recursive: true, force: true });
  }
  const sneaky = LY.fillLayout(LY.parseHtml('<p data-line="2.1">x</p><style>p{color:red}</style></style><script>x</script>'), { lines: new Map([['2.1', '<b>not markup</b>']]), entries: new Map(), fields: {} });
  check('layout: what is printed is rebuilt from what was read: a line\'s text is escaped, never markup', sneaky.html.includes('&lt;b&gt;not markup&lt;/b&gt;') && !/<b>not markup/.test(sneaky.html) && !/<script/i.test(sneaky.html), sneaky.html);
}

// 9. Your keywords and your rules (RULES.md 4.9, public/yours.mjs): each condition both ways, each action, the order, the limits
{
  const Y = await import('../public/yours.mjs'); const O = await import('../public/outcome.mjs');
  const NOW = Date.parse('2026-12-11T12:00:00Z');
  const me = { skills: ['Python', 'SQL'], yearsExp: 0, gradYear: 2027, country: 'India', degree: 'Bachelor', experience: [] };
  const P = (yours = {}, p = {}) => O.personOf({ ...me, ...p }, { yearsAbove: 2, source: {} }, NOW, yours);
  // (fixture changed 2026-12-13: the role asks 0 years, not 1, since a year above the person's is now a close call or a
  // set-aside, and these tests are about keywords and rules, not years)
  const long = ' We build robots for warehouses. You will write Python and SQL services and work with the mechanical team on actuators every day.'.repeat(4);
  const job = (j = {}) => ({ id: 'k1', title: 'Mechatronics Engineer', company: 'Acme Robotics', type: 'Full-time', level: 'Entry', cs: null, specialty: 'Robotics & Autonomy', field: 'Computing', yearsMin: 0, location: 'Pune, India', workMode: 'Hybrid', visa: 'Not stated',
    skills: [{ name: 'Python', sure: true }, { name: 'SQL', sure: true }, { name: 'Kubernetes', sure: true }], sources: [{ source: 'ats' }], postedAt: new Date(NOW - 2 * 864e5).toISOString(), precision: 'date', firstSeen: new Date(NOW - 2 * 864e5).toISOString(), description: `Requirements:${long} Robótica y control.`, ...j });
  const pf = (x = {}) => ({ rd: 1, pl: [{ t: 'Pune, India', c: 'India' }], nice: ['Kubernetes'], ...x });
  const run = (y, j = job(), f = pf(), ctx = {}, p = {}) => { if (y.rules) y = { ...y, rules: y.rules.map(r => Y.checkRule(r).rule || (() => { throw new Error(Y.checkRule(r).error); })()) }; const PP = P(y, p); const base = O.outcomeOf(j, f, PP); const h = Y.matchLayer(j, f, base, PP, { now: NOW, ...ctx }); return { base, h, r: h ? Y.applyLayer(base, h, PP) : base, PP }; };
  // keywords: whole words, case and accents ignored, title and the posting's own text
  check('keywords: whole words, case and accents ignored, in the title and the posting\'s own text', Y.wordsIn(job(), ['MECHATRONICS', 'robotica', 'actuators']).length === 3 && !Y.wordsIn(job(), ['robot', 'mechatronic']).length && Y.wordsIn(job(), ['work with the mechanical team']).length === 1);
  check('keywords: the company\'s own part of a posting is not read', !Y.wordsIn(job({ description: `About us: we are a robotics firm with free lunches and ping pong.\n\nRequirements:${long}` }), ['ping pong']).length);
  const also = run({ also: ['mechatronics', 'plc'] });
  check('keywords: Also look for shows a role the computing filter is unsure of, and says why', also.base.o === 'close' && also.r.o === 'fit' && also.r.lines[0] === 'Shown because it matches one of your 2 keywords: mechatronics.', JSON.stringify(also.r.lines));
  check('keywords: Also look for lets a role alert though it is not computing work for sure', O.alertable(job(), also.r, also.PP) && !O.alertable(job(), also.base, also.PP));
  const abroad = run({ also: ['mechatronics'] }, job(), pf({ pl: [{ t: 'Munich, Germany', c: 'Germany' }] }));
  check('keywords: Also look for still obeys place (a role abroad stays set aside, and never alerts)', abroad.r.o === 'aside' && abroad.r.rule === 'place' && !O.alertable(job(), abroad.r, abroad.PP), abroad.r.why);
  const noSkills = run({ also: ['mechatronics'] }, job({ cs: false, level: 'Mid', title: 'Mechatronics Engineer II', skills: ['PLC', 'SolidWorks', 'AutoCAD'].map(name => ({ name, sure: true })) }), pf({ nice: [] }));
  check('keywords: Also look for lifts "none of the skills it names" (another field\'s skills), nothing else', noSkills.base.rule === 'skills' && noSkills.r.o === 'fit', `${noSkills.base.rule} ${noSkills.r.o}`);
  const never = run({ also: ['mechatronics'], never: ['unpaid', 'robótica'] });
  check('keywords: Never show sets aside, in words, and wins over Also look for', never.r.o === 'aside' && never.r.rule === 'keyword' && never.r.why === 'Set aside by your keyword: robótica.' && never.r.base.o === 'close', never.r.why);
  const closedR = run({ also: ['mechatronics'], rules: [{ id: 'f', name: 'Fit', if: [{ fact: 'title', op: 'any', value: ['engineer'] }], then: [{ do: 'fit' }, { do: 'allowApply' }] }] }, job({ closedAt: '2026-12-10T00:00:00Z' }));
  check('limit: a role taken down is never shown as open, whatever a keyword or rule says', closedR.r.o === 'closed');
  const doubt = run({ rules: [{ id: 'f', name: 'Fit', if: [{ fact: 'title', op: 'any', value: ['engineer'] }], then: [{ do: 'fit' }] }] }, job({ doubt: { level: 'strong', reasons: ['a talent pool'] } }));
  check('limit: a role that may not be a real opening stays not open', doubt.r.o === 'closed' && doubt.r.rule === 'doubt');
  // every condition, both ways
  const rule = (c, then = [{ do: 'label', text: 'x' }]) => ({ rules: [{ id: 'c', name: 'C', if: [c], then }] });
  const hit = (c, j = job(), f = pf(), ctx = {}, p = {}) => !!run(rule(c), j, f, ctx, p).h?.rules.includes('c');
  const CASES = [
    [{ fact: 'title', op: 'all', value: ['mechatronics', 'engineer'] }, {}, { title: 'Mechatronics Technician' }],
    [{ fact: 'title', op: 'none', value: ['senior'] }, {}, { title: 'Senior Mechatronics Engineer' }],
    [{ fact: 'text', op: 'any', value: ['on-call', 'warehouses'] }, {}, { description: 'Requirements: Python.' }],
    [{ fact: 'anywhere', op: 'any', value: ['mechatronics'] }, {}, { title: 'Engineer', description: 'Requirements: Python.' }],
    [{ fact: 'skill', op: 'requires', value: ['python'] }, {}, { skills: [{ name: 'Go', sure: true }] }],
    [{ fact: 'skill', op: 'nice', value: ['Kubernetes'] }, {}, { skills: [{ name: 'Python', sure: true }] }],
    [{ fact: 'company', op: 'contains', value: ['acme'] }, {}, { company: 'Globex' }],
    [{ fact: 'company', op: 'not', value: ['Globex'] }, {}, { company: 'Globex' }],
    [{ fact: 'kind', op: 'is', value: ['Robotics & Autonomy'] }, {}, { specialty: 'Backend' }],
    [{ fact: 'field', op: 'not', value: ['Business'] }, {}, { field: 'Business' }],
    [{ fact: 'computing', op: 'is', value: 'unsure' }, {}, { cs: true }],
    [{ fact: 'country', op: 'is', value: ['India'] }, {}, {}, null, pf({ pl: [{ t: 'Berlin', c: 'Germany' }] })],
    [{ fact: 'place', op: 'contains', value: ['pune'] }, {}, { location: 'Delhi, India' }],
    [{ fact: 'remote', op: 'is', value: 'not remote' }, {}, {}, null, pf({ pl: [{ t: 'Remote', r: 1 }] })],
    [{ fact: 'remote', op: 'is', value: 'limited to countries' }, {}, {}, pf({ pl: [{ t: 'Remote - India', c: 'India', r: 1 }] }), pf()],
    [{ fact: 'workMode', op: 'is', value: ['Hybrid'] }, {}, { workMode: 'Remote' }],
    [{ fact: 'level', op: 'is', value: ['Not stated'] }, { level: 'Not stated' }, {}],
    [{ fact: 'years', op: 'atMost', value: 2 }, {}, { yearsMin: 5 }],
    [{ fact: 'years', op: 'notStated' }, { yearsMin: null }, {}],
    [{ fact: 'degree', op: 'is', value: ["Master's"] }, {}, {}, pf({ dg: { l: 3, q: 'MS required' } }), pf()],
    [{ fact: 'pay', op: 'atLeast', value: 100 }, { pay: { min: 90, max: 120 } }, { pay: { min: 50, max: 80 } }],
    [{ fact: 'pay', op: 'notStated' }, {}, { pay: { min: 50, max: 80 } }],
    [{ fact: 'type', op: 'is', value: ['Internship'] }, { type: 'Internship' }, {}],
    [{ fact: 'visa', op: 'is', value: ['Security clearance'] }, { visa: 'Security clearance' }, {}],
    [{ fact: 'offers', op: 'is', value: ['relocation'] }, {}, {}, pf({ rl: 1 }), pf()],
    [{ fact: 'workRight', op: 'is', value: ['United States'] }, {}, {}, pf({ wi: 'United States' }), pf()],
    [{ fact: 'language', op: 'requires', value: ['German'] }, {}, {}, pf({ lg: { r: ['German'] } }), pf({ lg: { p: ['German'] } })],
    [{ fact: 'language', op: 'writtenIn', value: ['English'] }, {}, {}, pf(), pf({ wl: 'German' })],
    [{ fact: 'unpaid', op: 'is', value: true }, {}, {}, pf({ up: 1 }), pf()],
    [{ fact: 'posted', op: 'within', value: 3 }, {}, { postedAt: new Date(NOW - 9 * 864e5).toISOString() }],
    [{ fact: 'source', op: 'is', value: ['ats'] }, {}, { sources: [{ source: 'linkedin' }] }],
    [{ fact: 'source', op: 'not', value: ['linkedin'] }, {}, { sources: [{ source: 'linkedin' }] }],
    [{ fact: 'base', op: 'is', value: ['close call'] }, {}, { cs: true }],
    [{ fact: 'baseRule', op: 'is', value: ['years'] }, { cs: true, yearsMin: 6 }, { cs: true }],
    [{ fact: 'skillCount', op: 'haveAtLeast', value: 2 }, {}, { skills: [{ name: 'Go', sure: true }] }],
    [{ fact: 'skillCount', op: 'haveAll' }, { skills: [{ name: 'Python', sure: true }] }, {}],
    [{ fact: 'skillCount', op: 'namedAtLeast', value: 3 }, {}, { skills: [{ name: 'Go', sure: true }] }],
  ];
  const wrong = [];
  for (const [c, yes, no, pfYes, pfNo] of CASES) if (!hit(c, job(yes), pfYes || pf()) || hit(c, job(no), pfNo || pf())) wrong.push(`${c.fact} ${c.op}`);
  check(`rules: each of ${CASES.length} conditions matches its role and not the other (title, text, anywhere, skill, company, kind, field, computing, country, place, remote, work mode, level, years, degree, pay, type, visa, offers, right to work, language, unpaid, posted, source, base outcome and rule, skills count)`, !wrong.length, wrong.join('; '));
  const ctxHit = (c, ctx) => hit(c, job(), pf(), ctx);
  check('rules: funded, funding stage, followed, blocked and saved-view conditions read the context, both ways',
    ctxHit({ fact: 'funded', op: 'is', value: true }, { funded: () => true }) && !ctxHit({ fact: 'funded', op: 'is', value: true }, { funded: () => false })
    && ctxHit({ fact: 'fundStage', op: 'is', value: ['Series A'] }, { fundStage: () => 'Series A' }) && !ctxHit({ fact: 'fundStage', op: 'is', value: ['Series A'] }, { fundStage: () => 'YC' })
    && ctxHit({ fact: 'followed', op: 'is', value: true }, { followed: () => true }) && ctxHit({ fact: 'blocked', op: 'is', value: false }, { blocked: () => false })
    && ctxHit({ fact: 'view', op: 'matches', value: ['v1'] }, { matchesView: (j, id) => id === 'v1' }) && !ctxHit({ fact: 'view', op: 'matches', value: ['v1'] }, { matchesView: () => false }));
  check('rules: "and none of" (unless) and "any" join', !run({ rules: [{ id: 'u', name: 'U', if: [{ fact: 'title', op: 'any', value: ['engineer'] }], unless: [{ fact: 'text', op: 'any', value: ['warehouses'] }], then: ['first'] }] }).h
    && run({ rules: [{ id: 'a', name: 'A', match: 'any', if: [{ fact: 'title', op: 'any', value: ['nurse'] }, { fact: 'company', op: 'is', value: ['Acme Robotics'] }], then: ['first'] }] }).h.rules[0] === 'a');
  // actions
  const R1 = (name, then, c = { fact: 'title', op: 'any', value: ['engineer'] }) => ({ id: name.toLowerCase().replace(/\W+/g, '-'), name, if: [c], then });
  const fitR = run({ rules: [R1('Robots are fine', [{ do: 'fit' }])] }, job(), pf({ pl: [{ t: 'Berlin', c: 'Germany' }] }));
  check('action: treat as a Fit, keeping what Lookout\'s rules said, and it alerts as a Fit (the rule decided)', fitR.r.o === 'fit' && fitR.r.base.o === 'aside' && fitR.r.base.rule === 'place' && fitR.r.lines[0] === 'A fit by your rule ‘Robots are fine’.' && O.alertable(job(), fitR.r, fitR.PP), JSON.stringify(fitR.r.lines));
  const asideR = run({ rules: [R1('No on-call roles', [{ do: 'aside' }], { fact: 'text', op: 'any', value: ['warehouses'] })] }, job({ cs: true }));
  check('action: set aside, in the rule\'s words, and never alerts', asideR.base.o === 'fit' && asideR.r.o === 'aside' && asideR.r.why === 'Set aside by your rule ‘No on-call roles’.' && O.outcomeLine(asideR.r) === asideR.r.why && !O.alertable(job({ cs: true }), asideR.r, asideR.PP));
  const both = run({ rules: [R1('First wins', [{ do: 'aside' }]), R1('Second', [{ do: 'fit' }, { do: 'last' }])] }, job({ cs: true }));
  check('order: for each kind of action the first matching rule wins (an outcome from the first, the order from the second)', both.r.o === 'aside' && both.r.asideBy === 'First wins' && both.r.order === 'last');
  const firstR = run({ rules: [R1('Up', ['first'])] }, job({ cs: true }));
  const k1 = O.orderKey(job({ cs: true }), firstR.r, NOW), k0 = O.orderKey(job({ cs: true }), firstR.base, NOW);
  const lastR = run({ rules: [R1('Down', ['last'])] }, job({ cs: true }));
  check('action: first / last keep the outcome and move the role inside its section', firstR.r.o === 'fit' && O.compareKeys(k1, k0) < 0 && O.compareKeys(O.orderKey(job({ cs: true }), lastR.r, NOW), k0) > 0 && k1[1] === k0[1]);
  const loud = run({ rules: [R1('Loud', [{ do: 'alert', loud: 'max' }])] }, job({ cs: true }), pf({ pl: [{ t: 'Berlin', c: 'Germany' }] }));
  const quiet = run({ rules: [R1('Hush', ['noalert'])] }, job({ cs: true }));
  check('action: alert at a loudness pushes even a set-aside role; never alert holds even for a Fit', loud.r.alert.loud === 'max' && O.alertable(job({ cs: true }), loud.r, loud.PP) && quiet.base.o === 'fit' && !O.alertable(job({ cs: true }), quiet.r, quiet.PP) && quiet.r.lines[0] === 'Never alerts, by your rule ‘Hush’.');
  const lab = run({ rules: [R1('Tag A', [{ do: 'label', text: 'Robots' }]), R1('Tag B', [{ do: 'label', text: 'Hybrid' }])] });
  check('action: labels add up, each with its rule', lab.r.labels.map(l => l.text).join() === 'Robots,Hybrid' && lab.r.labels[0].rule === 'Tag A');
  const ap1 = run({ rules: [R1('Allow', ['allowApply']), R1('Forbid', ['forbidApply'])] }), ap2 = run({ rules: [R1('Forbid', ['forbidApply']), R1('Allow', ['allowApply'])] });
  check('limit: "may not send" beats "may send", whichever rule comes first', ap1.r.apply.may === false && ap1.r.apply.rule === 'Forbid' && ap2.r.apply.may === false);
  check('action: allow Apply for me alone says so', run({ rules: [R1('Allow', ['allowApply'])] }).r.apply.may === true);
  check('rules switched off do nothing', !run({ rules: [{ ...R1('Off', ['aside']), on: false }] }).h);
  // the format: refused with the field named
  const err = r => Y.checkRule(r, { views: [{ id: 'v1', name: 'Fresh' }], rules: O.BASE_RULES.map(x => x.id) }).error || '';
  check('format: invalid rules are refused, naming the field', /^name:/.test(err({ if: [], then: [] })) && /^if: at least one/.test(err({ name: 'x', if: [], then: ['fit'] })) && /^if\[0\]\.fact:/.test(err({ name: 'x', if: [{ fact: 'colour' }], then: ['fit'] }))
    && /^if\[0\]\.op:/.test(err({ name: 'x', if: [{ fact: 'years', op: 'about' }], then: ['fit'] })) && /^if\[0\]\.value:/.test(err({ name: 'x', if: [{ fact: 'years', op: 'atLeast', value: 'two' }], then: ['fit'] }))
    && /^if\[0\]\.value: there is no saved view/.test(err({ name: 'x', if: [{ fact: 'view', op: 'matches', value: ['Old'] }], then: ['fit'] })) && /^then\[1\]: two actions of one kind/.test(err({ name: 'x', if: [{ fact: 'unpaid', op: 'is', value: true }], then: ['fit', 'aside'] }))
    && /^then\[0\]\.loud:/.test(err({ name: 'x', if: [{ fact: 'unpaid', op: 'is', value: true }], then: [{ do: 'alert', loud: 'loudest' }] })) && /^if\[0\]\.value: "Mars"/.test(err({ name: 'x', if: [{ fact: 'country', op: 'is', value: ['Mars'] }], then: ['fit'] })), err({ name: 'x', if: [{ fact: 'colour' }], then: ['fit'] }));
  check('format: a view named by its name is stored by its id', Y.checkRule({ name: 'x', if: [{ fact: 'view', op: 'matches', value: ['Fresh'] }], then: ['first'] }, { views: [{ id: 'v1', name: 'Fresh' }] }).rule.if[0].value[0] === 'v1');
  // Lookout's own rules: switches and numbers
  const sen = job({ cs: true, title: 'Senior Software Engineer', yearsMin: null, level: 'Senior' });
  check('base rules: switching one off takes it out (set aside and its close calls)', run({}, sen).r.rule === 'senior' && run({ base: { off: { senior: 'x' } } }, sen).r.o === 'fit' && run({ base: { off: { computing: 'x' } } }).r.o === 'fit');
  check('base rules: the numbers are read (senior band from 0 years, internships from 1 year)', run({ base: { n: { seniorFrom: 0, seniorTo: 1 } } }, sen).r.open?.[0]?.f === 'level' && run({ base: { n: { seniorFrom: 0, seniorTo: 0 } } }, sen).r.o === 'fit' && run({ base: { n: { internFrom: 1 } } }, job({ cs: true, type: 'Internship', level: 'Intern' }), pf(), {}, { yearsExp: 2, gradYear: 2020 }).r.rule === 'overqualified' && run({}, job({ cs: true, type: 'Internship', level: 'Intern' }), pf(), {}, { yearsExp: 2, gradYear: 2020 }).r.o === 'fit');
  // R-4.1-09: a minimum and an "up to" in one line (Brillio, "Senior AI/ML Engineer", Bangalore): the minimum is the requirement
  { const T = await import('../src/taxonomy.mjs'); const E = await import('../src/enrich.mjs'); const PO = await import('../src/posting.mjs');
    const line = '• Experience Range: With at least 2 years of hands-on experience in data science and machine learning, including practical expertise in GCP, ML Ops, and advanced analytics, and up to 4 years in total. Key Responsibilities: 1. Design, develop, and deploy end-to-end machine learning pipelines on Google Cloud Platform using Python, PySpark, and BigQuery. Experience with Vertex AI is a plus.';
    const text = `Job requirements\n${line}\n${'We work on data products for large clients across many industries and teams. '.repeat(5)}`;
    const y = T.yearsOf('Senior AI/ML Engineer - R01574592', text);
    check('years (R-4.1-09): "at least 2 years ... and up to 4 years in total" is a minimum of 2 and a ceiling of 4, stated (a "plus" later in the same line does not soften it)', y.min === 2 && y.max === 4 && y.sure === 'stated', JSON.stringify(y));
    const e = E.enrich({ title: 'Senior AI/ML Engineer - R01574592', company: 'Brillio', description: text, location: 'Bangalore, Karnataka, India', url: 'https://example.test/brillio', source: 'ats' });
    const r = O.outcomeOf({ ...e, id: 'b1', cs: true }, PO.readPosting(e), O.personOf({ ...me, yearsExp: 0 }, { yearsAbove: 2, source: {} }, NOW));
    check('years (R-4.1-09): for 0 years with "years above" 2 that role is a Close call, not a Fit', r.o === 'close' && r.open[0].f === 'years', `${e.yearsMin}-${e.yearsMax} ${e.yearsSure} ${r.o} ${JSON.stringify(r.open)}`);
    check('years (R-4.1-09): "up to 2 years" alone is still only a maximum', T.yearsOf('Developer', 'Requirements:\nUp to 2 years of experience in web development.').min === null);
    // a reported For you (2026-12-11): two roles came back as fits for 0 years with "years above" 2
    const zero = O.personOf({ ...me, yearsExp: 0, country: '' }, { yearsAbove: 2, source: {} }, NOW);
    const filler = 'We build software for payments and banking across many countries, with small teams that own their work. '.repeat(4);
    const roleOf = (title, company, body) => { const e = E.enrich({ title, company, description: `${body}\n${filler}`, location: 'Europe', url: `https://example.test/${company}`, source: 'ats' }); return { e, r: O.outcomeOf({ ...e, id: company, cs: true }, PO.readPosting(e), zero) }; };
    // Solidgate "Mid/Senior Backend Engineer (Banking)": "preferred" in the brackets is about Node.js, not the years
    const sg = roleOf('Mid/Senior Backend Engineer (Banking)', 'Solidgate', "You're a great fit if you have\n— 2+ years of backend development experience (Node.js/TypeScript preferred, but other backend programming languages are considered as well)\n— Strong command of SQL — PostgreSQL or MySQL");
    check('years (R-4.1-09): "2+ years of backend development experience (Node.js/TypeScript preferred, but ...)" states 2 years; the preference is about the languages', sg.e.yearsMin === 2 && sg.e.yearsSure === 'stated', `${sg.e.yearsMin} ${sg.e.yearsSure}`);
    // (line changed 2026-12-13 by the owner's rule; with the default of 0 years above the same role is set aside)
    const sg0 = O.outcomeOf({ ...sg.e, id: 'Solidgate0', cs: true }, PO.readPosting(sg.e), O.personOf({ ...me, yearsExp: 0, country: '' }, { yearsAbove: 0, source: {} }, NOW));
    check('years (R-4.5-10): so for 0 years with "years above" 2 that role is a Close call with the check line, not a Fit; with the default 0 it is set aside', sg.r.o === 'close' && sg.r.open[0].line === 'Asks for more experience than you have: 2+ years: “— 2+ years of backend development experience (Node.js/TypeScript preferred, but other backend programming languages are considered as well)”. You have 0 years.'
      && sg0.o === 'aside' && sg0.rule === 'years' && /^Asks for at least 2 years: “— 2\+ years of backend/.test(sg0.why), JSON.stringify([sg.r.open || sg.r.why, sg0.why]));
    const jg = T.yearsOf('Software Engineer Applied AI', 'About the role\nThe ideal candidate will have at least two years of software engineering experience, with strong expertise in LLM-powered applications, full-stack development, and scalable system architecture.\nRequirements\nAt least 2 years of relevant software engineering experience.');
    check('years (R-4.1-09): "The ideal candidate will have at least two years" is a requirement, not a preference (Jobgether)', jg?.min === 2 && jg.sure !== 'preferred', JSON.stringify(jg));
    check('years (R-4.1-09): a bracket that is only the preference still softens: "3+ years of Go experience (preferred)"', T.yearsOf('Developer', 'Requirements:\n3+ years of Go experience (preferred)').sure === 'preferred');
    // Anduril "Senior Machine Learning Tracking Engineer": the years are under Preferred Qualifications, so not a stated
    // requirement; the title's level is read as well (R-4.5-11) and the stronger answer stands
    const anduril = "Required Qualifications\n• Professional experience in one or more of Python, Rust, C++, or C, with a clear track record of using these languages professionally\n• Experience with GitHub and CI/CD pipelines\nPreferred Qualifications\n• Pytorch\n• Master's, PhD, or 2–3+ years of professional experience in machine learning, especially model deployment";
    const an = roleOf('Senior Machine Learning Tracking Engineer', 'Anduril', anduril);
    check('years (R-4.1-09): "Master\'s, PhD, or 2–3+ years" under Preferred Qualifications is a preference', an.e.yearsMin === 2 && an.e.yearsSure === 'preferred', `${an.e.yearsMin} ${an.e.yearsSure}`);
    check('title (R-4.5-11): a Senior title whose years are only preferred is set aside for 0 years, saying so', an.r.o === 'aside' && an.r.rule === 'senior' && /^The title says Senior, and it only prefers 2\+ years: “Master's, PhD, or 2–3\+ years/.test(an.r.why) && /you have 0 years of paid work\.$/.test(an.r.why), an.r.why || an.r.o);
    const an2 = O.outcomeOf({ ...an.e, id: 'a2', cs: true }, PO.readPosting(an.e), O.personOf({ ...me, yearsExp: 2, gradYear: 2022, country: '' }, { yearsAbove: 2, source: {} }, NOW));
    check('title (D24): ...and a Close call for 2 years of paid work (the senior band), not a Fit', an2.o === 'close' && an2.open[0].f === 'level', JSON.stringify(an2.open || an2.why));
    const plain = roleOf('Machine Learning Tracking Engineer', 'Anduril2', anduril);
    check('years (R-4.5-10): the same years only preferred on a title with no level word: one step softer, a Fit for 0 years', plain.r.o === 'fit', JSON.stringify(plain.r.open || plain.r.why)); }
  check('base rules: a bad number is refused; taken down and not a real opening are not switches', !!Y.checkBaseNumber('seniorTo', 1, { seniorFrom: 3 }).error && !!Y.checkBaseNumber('closeDays', -1).error && !O.SWITCHABLE.has('closed') && !O.SWITCHABLE.has('doubt'));
}

// Keeping the rules sharp (RULES.md 4.7, src/tuning.mjs): the batch, the quote check, the tally, the dry run, expiry,
// Undo, and the word lists on top of the shipped vocabulary. No agent program is started.
{
  const TU = await import('../src/tuning.mjs'); const K = await import('../src/kind.mjs'); const SK = await import('../public/skills.mjs');
  const { FitEngine } = await import('../src/fit.mjs'); const E = await import('../src/enrich.mjs'); const { agentSettings } = await import('../src/agentsettings.mjs');
  const RA = await import('../src/runagent.mjs');
  // the quote check
  check('tuning, quotes: found whatever the case, spacing, curly quotes and dashes', TU.quoteFound('“You will  BUILD  services’ APIs”', ['you will build services\' apis — daily']) && TU.quoteFound('build  services', ['We build\nservices.']) && TU.quoteFound('long-term', ['a long–term role']));
  check('tuning, quotes: words that are not in the posting, or under 4 characters, are not found', !TU.quoteFound('build rockets', ['We build services.']) && !TU.quoteFound('We', ['We build']) && !TU.quoteFound('', ['x']));
  // the batch picker, on made-up roles and outcomes
  {
    const t0 = Date.parse('2026-12-01T00:00:00Z'); const mk = (id, o, extra = {}) => ({ id, title: `Role ${id}`, company: `Co ${id}`, firstSeen: new Date(t0 + Number(id.replace(/\D/g, '')) * 6e4).toISOString(), _o: o, ...extra });
    const pool = [];
    for (let i = 1; i <= 60; i++) pool.push(mk(`f${i}`, { o: 'fit' }));
    for (let i = 1; i <= 30; i++) pool.push(mk(`c${i}`, { o: 'close', open: [{ line: 'x' }] }));
    for (const [r, k] of [['place', 30], ['years', 30], ['degree', 3]]) for (let i = 1; i <= k; i++) pool.push(mk(`${r}${i}`, { o: 'aside', rule: r }));
    pool.push({ ...mk('c99', { o: 'close', open: [{ line: 'x' }] }), title: 'Role c30', company: 'Co c30' }); // the same title at the same company
    const acted = new Map([['f1', { job: pool.find(j => j.id === 'f1'), why: 'the person saved it' }]]);
    const b = TU.pickBatch({ pool, acted, judge: j => j._o, size: 100 });
    const of = p => b.filter(x => x.job.id.startsWith(p) && x.job.id !== 'f1');
    const aside = b.filter(x => x.r.o === 'aside');
    check('tuning, batch: about 100, the roles the person acted on first, then about 40% open, 35% set aside, the rest fits', b.length === 100 && b[0].job.id === 'f1' && b[0].picked === 'the person saved it' && of('c').length === 30 && aside.length === 35 && of('f').length === 34, `${b.length} ${of('c').length} ${aside.length} ${of('f').length}`);
    check('tuning, batch: the set-aside roles are spread across the rules (a rule with 3 gives all 3), newest first within each part', aside.filter(x => x.r.rule === 'degree').length === 3 && aside.filter(x => x.r.rule === 'place').length === 16 && of('f')[0].job.id === 'f60' && of('c')[0].job.id === 'c99');
    check('tuning, batch: one role per company and title', b.filter(x => x.job.title === 'Role c30' && x.job.company === 'Co c30').length === 1);
    const short = TU.pickBatch({ pool: pool.filter(j => !j.id.startsWith('c')), judge: j => j._o, size: 100 });
    check('tuning, batch: a part that runs short gives its room to the others (no open roles: 40 set aside, 60 fits)', short.length === 100 && short.filter(x => x.r.o === 'aside').length === 40 && short.filter(x => x.r.o === 'fit').length === 60, `${short.filter(x => x.r.o === 'aside').length}`);
  }
  // the vocabulary overlay: this computer's words win over the shipped lists
  {
    const before = K.classify({ title: 'Glimmerforge Engineer', description: '' });
    K.setVocab(TU.mergeVocab({ notComputing: [{ word: 'glimmerforge', kind: 'Other' }] }, { ...TU.blankOverlay(), computing: [{ word: 'glimmerforge', kind: 'Backend' }] }));
    const after = K.classify({ title: 'Glimmerforge Engineer', description: '' });
    K.setVocab(TU.mergeVocab({ notComputing: [{ word: 'glimmerforge', kind: 'Other' }] }, { ...TU.blankOverlay(), drop: ['glimmerforge'] }));
    const dropped = K.classify({ title: 'Glimmerforge Engineer', description: '' });
    K.setVocab({});
    check('tuning, overlay: a title word added here makes the role computing work of its kind, over a shipped list that says otherwise', before.cs === null && after.cs === true && after.kind === 'Backend' && dropped.cs === null, JSON.stringify([before.cs, after.cs, after.kind, dropped.cs]));
    const text = 'Requirements:\n- Experience running services on Kubernetees in production.\n- You know Glimmerdb well.\n' + 'We build tools for teams and ship each week. '.repeat(8);
    const j = { title: 'Backend Developer', company: 'Ovl', description: text };
    const s0 = E.readSkills(j).map(s => s.name);
    SK.setSkillOverlay({ spellings: [{ skill: 'Kubernetes', form: 'Kubernetees' }], skills: [{ name: 'Glimmerdb', group: 'Data' }] });
    const s1 = E.readSkills(j).map(s => s.name);
    SK.setSkillOverlay({});
    const s2 = E.readSkills(j).map(s => s.name);
    check('tuning, overlay: another spelling finds the skill, a new skill is read, and taking the overlay away takes them back', !s0.includes('Kubernetes') && s1.includes('Kubernetes') && s1.includes('Glimmerdb') && !s2.includes('Kubernetes') && !s2.includes('Glimmerdb'), JSON.stringify([s0, s1, s2]));
  }
  // the service, end to end, with a clock of its own
  let clock = Date.parse('2026-12-11T06:00:00Z'); const iso = t => new Date(t).toISOString();
  const body = 'We build services for clinics and ship each week with a small team. You will review code, write tests and talk to the people who use what you build. ';
  let n = 0;
  const mk = (title, line, o = {}) => { const e = E.enrich({ source: 'ats', url: `https://jobs.example/tune/${++n}`, title, company: o.company || `Tuneco ${n}`, location: 'Pune, India', description: `Requirements:\n${line}\n0-1 years of experience.\n${body.repeat(3)}` });
    const k = K.classify(e); return { ...e, cs: k.cs, specialty: k.kind, csWhy: k.why, id: `tune-${n}`, postedAt: iso(clock), firstSeen: iso(clock), precision: 'minute', sources: [{ source: 'ats' }] }; };
  // (the Glimmerforge and Quillmark lines name no programming skill, so the rules cannot tell whether it is computing work)
  const G = 'You will build Glimmerforge rigs with our field crew every day.'; const Q = 'You will build Quillmark rigs with our field crew every day.'; const Z = 'You will build Zephyr apps in Python and SQL with the team.';
  const jobs = [];
  for (let i = 0; i < 3; i++) jobs.push(mk('Glimmerforge Engineer', G));
  for (let i = 0; i < 3; i++) jobs.push(mk('Quillmark Engineer', Q));
  for (let i = 0; i < 4; i++) jobs.push(mk('Backend Developer', Z)); // the first saved, the other three hidden by the person
  for (let i = 0; i < 40; i++) jobs.push(mk('Backend Developer', 'Python and SQL, with Docker.'));
  jobs.push({ ...mk('Backend Developer', 'Python.'), description: 'Python only.' }); // under 300 characters of text: never in a batch
  const profile = { name: 'Rowan Tuneby', email: 'rowan@example.com', phone: '+91 98765 43210', headline: 'B.Tech student, Rowan Tuneby, rowan@example.com, https://rowan.example.dev', github: 'https://github.com/rowan-example',
    skills: ['Python', 'SQL', 'Docker', 'Java', 'JavaScript', 'React', 'Node.js', 'Git', 'AWS', 'C++', 'TypeScript', 'PostgreSQL'], yearsExp: 0, degree: 'Bachelor', gradYear: 2027, country: 'India' };
  const entry = { id: 'p1', label: 'Rowan', yours: { also: [], never: [], rules: [], base: {} } };
  const S = { jobs, fitCounts: {}, tracking: { [jobs[6].id]: { status: 'saved', at: iso(clock) }, ...Object.fromEntries([7, 8, 9].map(i => [jobs[i].id, { hidden: true, at: iso(clock) }])) }, agentRuns: [], settings: {} };
  const profiles = () => [{ id: 'p1', label: 'Rowan', profile, own: {}, entry, open: true }];
  const engine = new FitEngine({ state: S, profiles, now: () => clock });
  const yrs = { get: () => entry.yours, setWords: (p, list, w) => { const before = entry.yours[list]; entry.yours = { ...entry.yours, [list]: w }; return { before, after: w, added: w.filter(x => !before.includes(x)), removed: before.filter(x => !w.includes(x)) }; },
    saveRule: (p, r) => { const rule = { ...r, id: r.id || `r${Date.now()}` }; entry.yours = { ...entry.yours, rules: [...entry.yours.rules.filter(x => x.id !== rule.id), rule] }; return { after: rule, index: entry.yours.rules.length - 1 }; },
    deleteRule: (p, id) => { entry.yours = { ...entry.yours, rules: entry.yours.rules.filter(x => x.id !== id) }; } };
  let overlay = TU.blankOverlay(); let relabels = 0;
  const applyOverlay = (ov, { skills } = {}) => { K.setVocab(TU.mergeVocab({}, ov)); SK.setSkillOverlay(TU.skillOverlayOf(ov)); relabels++;
    for (const j of S.jobs) { const k = K.classify(j); Object.assign(j, { cs: k.cs, specialty: k.kind, csWhy: k.why }); if (skills) j.skills = E.readSkills(j); } };
  const started = [];
  const runner = { on: true, settings: () => ({ on: runner.on }), check: () => (runner.why || ''), active: () => started.filter(r => !r.ended).length, program: async () => ({}),
    start: o => { const r = { id: `run${started.length + 1}`, startedAt: iso(clock), purpose: o.purpose, company: o.company, prompt: o.prompt, onEnd: o.onEnd }; started.push(r); return r; } };
  let svc = null; const logs = [];
  const agentSet = agentSettings({ S, store: { touch() { } }, yrs, allProfiles: profiles, broadcast() { }, log: (...a) => logs.push(a.join(' ')), cleanProfile: x => x, fitOf: p => engine.ensureFit(p), setFit() { }, sourceIds: () => [], addWatch() { }, setComputer() { }, cleanAppearance: x => x,
    slotFor: t => svc.slotFor(t), onUndo: e => svc.onUndo(e) });
  svc = TU.tuningService({ S, store: { touch() { } }, engine, yrs, agentSet: () => agentSet, openProfile: () => profiles()[0], runner, ctxFor: () => ({}), log: (...a) => logs.push(a.join(' ')), broadcast() { },
    vocabBase: () => ({}), readOverlay: () => overlay, writeOverlay: ov => { overlay = TU.tidyOverlay(ov); }, applyOverlay, now: () => clock });
  check('tuning: Automatic is the step at first, and nothing has been counted', S.tuning.step === 'auto' && Object.values(S.tuning.stats).every(v => v === 0));
  // the brief
  clock += 36e5;
  const b1 = svc.brief({ part: 1 }); const b1all = [b1]; for (let p = 2; p <= b1.parts; p++) b1all.push(svc.brief({ part: p }));
  const roles1 = b1all.flatMap(x => x.roles); const ids1 = new Set(roles1.map(r => r.id));
  const briefText = JSON.stringify(b1all);
  check('tuning, brief: in parts of at most 20, the first with the instructions, the answer format and the profile; each role with its facts, outcome, reasons and own text', b1.parts >= Math.ceil(roles1.length / 20) && b1all.every(x => x.roles.length >= 1 && x.roles.length <= 20) && roles1.length === ids1.size && /never decide a role yourself/.test(b1.instructions) && b1.answerFormat === TU.TUNING_ANSWER && b1.profile.skills.length === 12 && b1.profile.graduationYear === 2027
    && !b1all[1].instructions && roles1.every(r => r.id && r.title && r.outcome && Array.isArray(r.why) && r.text.length >= 100 && r.computing && r.picked) && /Call get_tuning_brief with part 2/.test(b1.next), JSON.stringify(Object.keys(b1)));
  check('tuning, brief: only roles with 300 characters of their own text; and never the person\'s name, email, phone or links', !ids1.has(jobs[jobs.length - 1].id) && ids1.size === jobs.length - 1 && !/Rowan|Tuneby|rowan@|98765|rowan\.example|github\.com\/rowan/i.test(briefText), b1.profile.headline);
  // a review that is not in the format is refused whole
  const bad = (a, re) => { try { svc.save(a, { title: 'Test agent' }); return false; } catch (e) { return re.test(e.message) && /^Nothing was saved/.test(e.message); } };
  check('tuning, save: strictly checked: a field outside the format, a wrong batch, a claim with no quote are each refused, naming the field', bad({ batch: b1.batch, roles: [], extra: 1 }, /answer\.extra is not part of the format/) && bad({ batch: 'nope', roles: [] }, /batch "nope"/)
    && bad({ batch: b1.batch, roles: [{ id: roles1[0].id, right: false, misread: 'kind' }] }, /roles\[0\]\.quote/) && bad({ batch: b1.batch, roles: [], changes: [{ list: 'settings', op: 'add', word: 'x', evidence: [{ id: 'a', quote: 'abcd' }] }] }, /changes\[0\]\.list/) && S.tuning.stats.reviews === 0);
  const ev = (re, line, k) => roles1.filter(r => re.test(r.title) || r.text.includes(line)).filter(r => r.text.includes(line)).slice(0, k).map(r => ({ id: r.id, quote: line.slice(9, 50) }));
  const zev = roles1.filter(r => r.text.includes(Z) && r.id !== jobs[6].id).map(r => ({ id: r.id, quote: 'build Zephyr apps' }));
  const py = roles1.filter(r => r.text.includes('Python and SQL, with Docker.'));
  const r1 = svc.save({ batch: b1.batch, roles: [...roles1.map(r => ({ id: r.id, right: true })).slice(1), { id: roles1[0].id, right: false, misread: 'kind', word: 'x', quote: 'these words are in no posting' }],
    changes: [{ list: 'computing', op: 'add', word: 'Glimmerforge', kind: 'Backend', evidence: ev(/Glimmer/, G, 3) }, { list: 'computing', op: 'add', word: 'quillmark', kind: 'Data Engineering', evidence: ev(/Quill/, Q, 3) },
      { list: 'neverShow', op: 'add', word: 'zephyr', evidence: zev }, { list: 'newSkill', op: 'add', word: 'Glimmerdb', group: 'Data', evidence: [{ id: roles1[5].id, quote: 'words that are in no posting at all' }] },
      { list: 'alsoLookFor', op: 'add', word: 'docker', evidence: [{ id: py[0].id, quote: 'with Docker' }] }, { list: 'newSkill', op: 'add', word: 'Glimmerforge rigs', group: 'Other', evidence: [{ id: ev(/Glimmer/, G, 1)[0].id, quote: 'build Glimmerforge rigs' }] }, { list: 'skillSpelling', op: 'add', word: 'Pythonn', skill: 'Python', evidence: [{ id: py[3].id, quote: 'Python and SQL' }] }, { list: 'computing', op: 'remove', word: 'software engineer', evidence: [{ id: py[1].id, quote: 'Python and SQL' }] }],
    forDeveloper: [{ text: 'The years line is read as a minimum.', evidence: [{ id: py[2].id, quote: '0-1 years of experience' }] }] }, { title: 'Test agent' });
  const C = () => S.tuning.cands; const cand = key => C()[key];
  check('tuning, save: a claim whose quote is not in that posting, or whose quote and title do not hold the word, is left out and counted; a word built into Lookout is refused', r1.saved && S.tuning.stats.discarded === 3 && r1.leftOut.some(x => /nor its title holds "Pythonn"/.test(x)) && r1.leftOut.some(x => /not one the person acted on/.test(x)) && !cand('alsoLookFor|add|docker') && !cand('newSkill|add|glimmerdb') && r1.leftOut.some(x => /not in its posting/.test(x)) && r1.leftOut.some(x => /built into Lookout needs the developer/.test(x)) && S.tuning.stats.proposed === 8 && S.tuning.stats.reviews === 1, JSON.stringify(r1.leftOut));
  check('tuning, tally: no single review changes anything (3 roles from 1 review are counted, not applied)', cand('computing|add|glimmerforge')?.state === 'tally' && Object.keys(cand('computing|add|glimmerforge').for).length === 3 && !overlay.computing.length && relabels === 0 && !S.agentChanges.length);
  check('tuning: the misreading for the developer is kept with its role and quote', S.tuning.dev.length === 1 && S.tuning.dev[0].roles[0].quote === '0-1 years of experience');
  // the second review, on roles that came in since
  clock += 36e5;
  for (let i = 0; i < 2; i++) jobs.push(mk('Glimmerforge Engineer', G));
  for (let i = 0; i < 5; i++) jobs.push(mk('Quillmark Engineer', Q));
  for (let i = 0; i < 2; i++) { jobs.push(mk('Backend Developer', Z)); S.tracking[jobs.at(-1).id] = { hidden: true, at: iso(clock) }; }
  for (let i = 0; i < 10; i++) jobs.push(mk('Backend Developer', 'Python and SQL, with Docker and Git.'));
  clock += 36e5;
  const b2 = svc.brief({ part: 1 }); const b2all = [b2]; for (let p = 2; p <= b2.parts; p++) b2all.push(svc.brief({ part: p }));
  const roles2 = b2all.flatMap(x => x.roles);
  check('tuning, batch: a role reviewed already is not put in the next batch', b2.batch !== b1.batch && roles2.every(r => !ids1.has(r.id)) && roles2.length === 19, roles2.length);
  const ev2 = (line, k) => roles2.filter(r => r.text.includes(line)).slice(0, k).map(r => ({ id: r.id, quote: line.slice(9, 50) }));
  // (the Quillmark roles it does not cite are said to be misread too, so none of them counts against the change)
  const r2 = svc.save({ batch: b2.batch, roles: roles2.map(r => (r.text.includes(Q) ? { id: r.id, right: false, misread: 'computing', word: 'quillmark', quote: 'Quillmark rigs' } : { id: r.id, right: true })), changes: [{ list: 'computing', op: 'add', word: 'glimmerforge', kind: 'Backend', evidence: ev2(G, 2) }, { list: 'computing', op: 'add', word: 'quillmark', kind: 'Data Engineering', evidence: ev2(Q, 2) },
    { list: 'neverShow', op: 'add', word: 'zephyr', evidence: roles2.filter(r => r.text.includes(Z)).map(r => ({ id: r.id, quote: 'build Zephyr apps' })) }] }, { title: 'Test agent' });
  const g = cand('computing|add|glimmerforge'), q = cand('computing|add|quillmark'), z = cand('neverShow|add|zephyr');
  const glim = jobs.filter(j => /Glimmerforge/.test(j.title));
  check('tuning, tally: 5 different roles from 2 reviews apply it: the word list changes and the stored roles are labelled again', g.state === 'applied' && overlay.computing.some(x => x.word === 'glimmerforge' && x.kind === 'Backend') && relabels === 1 && glim.every(j => j.cs === true && j.specialty === 'Backend') && r2.appliedNow?.length === 1 && S.tuning.stats.applied === 1, JSON.stringify([g.state, g.why, overlay.computing]));
  check('tuning, dry run: a change that would flip more than 2% of stored roles beyond its supporters is held as a suggestion', q.state === 'held' && /more than 2% of/.test(q.why) && overlay.computing.every(x => x.word !== 'quillmark'), JSON.stringify([q.state, q.why]));
  check('tuning, dry run: a change that would set aside a role the person saved is held as a suggestion', z.state === 'held' && /set aside a role you saved or applied to/.test(z.why) && !entry.yours.never.length, JSON.stringify([z.state, z.why]));
  const rec = S.agentChanges[0];
  check('tuning, record: the change is in What your agent changed, marked as from a tuning review, with its roles and quotes', S.agentChanges.length === 1 && rec.tuning.key === 'computing|add|glimmerforge' && rec.tuning.roles.length === 5 && rec.tuning.roles.every(r => r.quote && r.title === 'Glimmerforge Engineer') && agentSet.list({ from: 'tuning' }).total === 1 && agentSet.list({ from: 'tuning' }).changes[0].fromTuning === true, String(JSON.stringify(rec)).slice(0, 300));
  // Undo blocks the same change until the person allows it again
  agentSet.undo(rec.id);
  check('tuning, Undo: takes the word away again, labels the roles again, and blocks the change', !overlay.computing.length && glim.every(j => j.cs === null) && g.state === 'blocked' && S.tuning.stats.undone === 1, JSON.stringify([overlay.computing, glim.map(j => j.cs), g.state]));
  svc.evaluate();
  check('tuning, Undo: a blocked change is not applied again, though its support still holds', g.state === 'blocked' && !overlay.computing.length && svc.overview().suggestions.some(s => s.key === g.key && s.state === 'blocked'));
  svc.act({ key: g.key, what: 'allow' }); svc.evaluate();
  check('tuning, Undo: once the person allows it again, it is applied again', g.state === 'applied' && overlay.computing.some(x => x.word === 'glimmerforge') && S.agentChanges.length === 2);
  // the person's buttons on a suggestion
  const ap = svc.act({ key: q.key, what: 'apply' });
  check('tuning, suggestions: Apply applies it, recorded as applied by you; Dismiss takes one away', /quillmark/.test(ap.applied) && overlay.computing.some(x => x.word === 'quillmark') && S.agentChanges[0].tuning.by === 'you' && (svc.act({ key: z.key, what: 'dismiss' }), z.state === 'dismissed') && !svc.overview().suggestions.some(s => s.key === z.key));
  // expiry: a change with no new support for 14 days goes
  const sp = cand('newSkill|add|glimmerforge rigs');
  clock += 13 * 864e5; svc.evaluate(); const at13 = sp.state; clock += 2 * 864e5; svc.evaluate();
  check('tuning, tally: a change with no new support for 14 days expires', at13 === 'tally' && sp.state === 'expired', `${at13} ${sp.state}`);
  const ov = svc.overview();
  check('tuning, numbers: reviews run, changes proposed, left out for a missing quote, held, applied, undone', ov.stats.reviews === 2 && ov.stats.proposed === 11 && ov.stats.discarded === 3 && ov.stats.held === 2 && ov.stats.applied === 3 && ov.stats.undone === 1 && ov.thresholds.roles === 5 && ov.thresholds.reviews === 2 && ov.thresholds.expireDays === 14, JSON.stringify(ov.stats));
  // when a review runs
  S.tuning.step = 'off'; const pOff = svc.plan(); S.tuning.step = 'auto'; runner.on = false; const pNoRun = svc.plan(); runner.on = true;
  runner.why = 'No agent is connected.'; const pNoAgent = svc.plan(); runner.why = '';
  check('tuning, when: Off runs nothing; with Let Lookout start your agent off, or no agent, it waits and says why', !pOff.due && pOff.state === 'off' && !pNoRun.due && /Let Lookout start your agent is off/.test(pNoRun.line) && !pNoAgent.due && /No agent is connected/.test(pNoAgent.line));
  clock += 36e5; for (let i = 0; i < 3; i++) jobs.push(mk('Backend Developer', 'Python and SQL with Kafka.')); clock += 6e4;
  S.tuning.step = 'saver'; const pSaver = svc.plan(); S.tuning.step = 'daily'; const pDaily = svc.plan(); S.tuning.step = 'auto'; const pAuto = svc.plan();
  check('tuning, when: with 3 roles built up a day after the last review, Saver waits for a full batch, Daily and Automatic start one', !pSaver.due && /when 97 more roles build up/.test(pSaver.line) && pDaily.due && pAuto.due, JSON.stringify([pSaver, pDaily.line, pAuto.line]));
  const run = await svc.tick(); const again = await svc.tick();
  check('tuning, when: the scheduler starts one tuning run with its own task, and not a second while it runs', run && started.length === 1 && started[0].purpose === 'tuning' && /a tuning review of how Lookout's rules read a batch of 3 job postings/.test(started[0].prompt) && /ask nothing/.test(started[0].prompt) && again === null && svc.plan().state === 'running');
  started[0].ended = true; started[0].onEnd({ id: 'run1', status: 'ended' }); S.agentRuns.unshift({ id: 'run1', purpose: 'tuning', startedAt: started[0].startedAt, status: 'ended' });
  const pAfter = svc.plan();
  check('tuning, when: after a run today, Daily and Saver wait until tomorrow; Automatic waits for more roles', !pAfter.due && (S.tuning.step = 'daily', !svc.plan().due) && (S.tuning.step = 'auto', true), pAfter.line);
  check('tuning, the run: no web or built-in tools, only its two Lookout tools, on Sonnet', (() => { const a = RA.claudeArgs({ mcpConfig: 'c.json', purpose: 'tuning' }); const i = a.indexOf('--tools'); const al = a.slice(a.indexOf('--allowedTools') + 1); return a[i + 1] === '' && al.join() === 'mcp__lookout__get_tuning_brief,mcp__lookout__save_tuning_review' && a[a.indexOf('--model') + 1] === 'sonnet' && !a.some(x => /WebSearch|WebFetch/.test(x)); })());
  // full-length postings: every part stays short enough for Claude Code to show whole (it moves an answer of more than
  // 50,000 characters into a file a review run cannot open), and a role left without a verdict is not lost
  {
    const long = 'You will own services from design to production, write tests, review code and talk to the people who use them every week, with care. ';
    const S2 = { ...S, tracking: {}, agentRuns: [], agentChanges: [], tuning: undefined, jobs: Array.from({ length: 130 }, (_, i) => { const j = mk(`Platform Developer ${i}`, 'Python and SQL, with Docker.'); return { ...j, description: `${j.description}\nResponsibilities:\n${Array.from({ length: 24 }, (_, k) => `- ${k + 1}. ${long}`).join('\n')}` }; }) };
    const engine2 = new FitEngine({ state: S2, profiles, now: () => clock });
    const svc2 = TU.tuningService({ S: S2, store: { touch() { } }, engine: engine2, yrs, agentSet: () => agentSet, openProfile: () => profiles()[0], runner, ctxFor: () => ({}), log() { }, broadcast() { }, vocabBase: () => ({}), readOverlay: () => TU.blankOverlay(), writeOverlay() { }, applyOverlay() { }, now: () => clock });
    const all = () => { const f = svc2.brief({ part: 1 }); const x = [f]; for (let p = 2; p <= f.parts; p++) x.push(svc2.brief({ part: p })); return x; };
    const p1 = all(); const p2 = all(); const ids = p1.flatMap(x => x.roles.map(r => r.id));
    const sent = p1.map(x => JSON.stringify(x, null, 1).length);
    check('tuning, brief: with full-length postings every part is under 40,000 characters as sent, holds every role once, and is the same on a second call', p1[0].rolesInBatch === 100 && ids.length === 100 && new Set(ids).size === 100 && sent.every(n => n < 40000) && p1.length > 5 && p1.length <= 20 && JSON.stringify(p1) === JSON.stringify(p2) && p1.flatMap(x => x.roles).some(r => /Lookout cut/.test(r.text)), JSON.stringify(sent));
    const left = ids.slice(0, 20); const s1 = svc2.save({ batch: p1[0].batch, roles: ids.slice(20).map(id => ({ id, right: true })) }, { title: 'Test agent' });
    clock += 36e5; const n1 = all(); const ids2 = n1.flatMap(x => x.roles.map(r => r.id));
    check('tuning, save: roles with no verdict are said to be missing and not counted as reviewed; they come back in the next batch', s1.judged === 80 && s1.leftOut.some(x => /20 roles have no verdict/.test(x)) && S2.tuning.reviews[0].judged === 80 && left.every(id => ids2.includes(id)) && !ids.slice(20).some(id => ids2.includes(id)), JSON.stringify([s1.judged, ids2.length]));
    svc2.save({ batch: n1[0].batch, roles: ids2.filter(id => !left.includes(id)).map(id => ({ id, right: true })) }, { title: 'Test agent' });
    clock += 36e5; const ids3 = all().flatMap(x => x.roles.map(r => r.id));
    check('tuning, save: a role left out twice does not go round for ever', !left.some(id => ids3.includes(id)) && !Object.keys(S2.tuning.again).length, ids3.length);
  }
  K.setVocab({}); SK.setSkillOverlay({});
}

// ---------------------------------------------------------------- posting text never fetched (R-4.1-02, build step 16)
{
  const FT = await import('../src/fulltext.mjs');
  const { sectionsOf } = await import('../public/skills.mjs');
  const r = (url, extra = {}) => FT.textRoute({ url, sources: [{ source: 'gh:x/y', url }], ...extra });
  const routes = {
    gh: r('https://job-boards.greenhouse.io/dvtrading/jobs/4732697005'), ghEu: r('https://job-boards.eu.greenhouse.io/riverlane/jobs/5010283101'),
    lever: r('https://jobs.lever.co/stradaeducation/d8109e92-5156-48e2-879f-c9ea299e971b/apply'), ashby: r('https://jobs.ashbyhq.com/saronic/6118e5ce-36b0-4f9a-a0c4-34dceb46b9c1'),
    workable: r('https://apply.workable.com/blueprint-health/j/6C902886A5/'), sr: r('https://jobs.smartrecruiters.com/Gameloft/744000163559639'),
    oracle: r('https://efds.fa.em5.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/job/74636'), wd: r('https://wd1.myworkdaysite.com/recruiting/avnet/External/job/Lexington-Kentucky/Business-Intelligence-Analyst_JR-024939-1'),
  };
  check('step 16, routes: each careers platform Lookout reads gives the one posting\'s public interface', routes.gh?.api === 'https://boards-api.greenhouse.io/v1/boards/dvtrading/jobs/4732697005' && routes.ghEu?.api === 'https://boards-api.greenhouse.io/v1/boards/riverlane/jobs/5010283101'
    && routes.lever?.api === 'https://api.lever.co/v0/postings/stradaeducation/d8109e92-5156-48e2-879f-c9ea299e971b' && routes.ashby?.api === 'https://api.ashbyhq.com/posting-api/job-board/saronic' && routes.ashby.board
    && routes.workable?.api === 'https://apply.workable.com/api/v1/widget/accounts/blueprint-health?details=true' && routes.sr?.api === 'https://api.smartrecruiters.com/v1/companies/Gameloft/postings/744000163559639'
    && /^https:\/\/efds\.fa\.em5\.oraclecloud\.com\/hcmRestApi\/resources\/latest\/recruitingCEJobRequisitionDetails\?.*Id=%2274636%22,siteNumber=CX_1$/.test(routes.oracle?.api) && routes.wd?.api === 'https://wd1.myworkdaysite.com/wday/cxs/avnet/External/job/Lexington-Kentucky/Business-Intelligence-Analyst_JR-024939-1', JSON.stringify(Object.fromEntries(Object.entries(routes).map(([k, v]) => [k, v?.api]))));
  check('step 16, routes: never a site that asks for a browser check (myworkdayjobs.com), one whose terms forbid reading (YC, Wellfound), or a plain employer page', !r('https://kla.wd1.myworkdayjobs.com/UR/job/Milpitas-CA/Software-Quality-Engineering-Intern_2642233-1') && !r('https://www.ycombinator.com/companies/encord/jobs/9Un7AzP-research-engineer') && !r('https://wellfound.com/jobs/123-x') && !r('https://www.metacareers.com/jobs/1766347491109788'));
  check('step 16, routes: an employer page carrying "gh_jid" is read through that company\'s Greenhouse board when Lookout knows it, and only then', r('https://careers.nintendo.com/?gh_jid=4472147009', { company: 'Nintendo' }) === null && FT.textRoute({ company: 'Nintendo', url: 'https://careers.nintendo.com/?gh_jid=4472147009' }, { boardOf: (c, p) => c === 'Nintendo' && p === 'greenhouse' ? 'nintendo' : '' })?.api === 'https://boards-api.greenhouse.io/v1/boards/nintendo/jobs/4472147009');
  // the text each interface gives; SmartRecruiters' company part sits under a heading the section reader knows
  const srText = FT.textFrom('smartrecruiters', { location: { city: 'Pune', country: 'in' }, jobAd: { sections: { companyDescription: { text: '<p>Acme Example builds tools for farmers and has 400 people.</p>' }, jobDescription: { text: '<p>You will build services in Go.</p>' }, qualifications: { text: '<ul><li>2+ years with Go and PostgreSQL</li></ul>' }, additionalInformation: { text: '<p>We are an equal opportunity employer.</p>' } } } });
  const secs = sectionsOf(srText.text, { company: 'Acme Example' }); const kindOf = w => secs.find(x => x.line.includes(w))?.kind;
  check('step 16, text: SmartRecruiters\' sections are kept apart: the company\'s words as the company\'s, the qualifications as requirements', kindOf('farmers') === 'company' && kindOf('build services') === 'role' && kindOf('2+ years') === 'required' && kindOf('equal opportunity') === 'company' && srText.location === 'Pune, in', JSON.stringify(secs));
  check('step 16, text: Greenhouse, Lever, Ashby, Workable, Oracle and Workday answers give their text', FT.textFrom('greenhouse', { content: '&lt;p&gt;Build things in Rust.&lt;/p&gt;', location: { name: 'Berlin' } }).text === 'Build things in Rust.'
    && /Python/.test(FT.textFrom('lever', { descriptionPlain: 'Intro', lists: [{ text: 'Requirements', content: '<li>Python</li>' }] }).text) && FT.textFrom('ashby', { descriptionPlain: 'Ashby text' }).text === 'Ashby text'
    && /Must know SQL/.test(FT.textFrom('workable', { description: '<p>Role</p>', requirements: '<p>Must know SQL</p>' }).text) && /Qualified/.test(FT.textFrom('oracle', { items: [{ ExternalDescriptionStr: '<p>Desc</p>', ExternalQualificationsStr: '<p>Qualified</p>' }] }).text)
    && FT.textFrom('workday', { jobPostingInfo: { jobDescription: '<p>WD</p>' } }).text === 'WD');

  // the queue, on made-up roles and a made-up clock; no request leaves the computer
  const long = w => `About the role\nYou will ${w} with the team every day and ship to customers often, from the first sketch to production.\nRequirements\n• Python and SQL\n• Docker and Git\n• Clear writing and a habit of asking questions, and a wish to learn more every week.\nYou will pair with an engineer in your first weeks and own a small part of the product by the end of your first month.`;
  let clock = Date.parse('2026-12-11T06:00:00Z'); const calls = []; const answers = {};
  const mkJob = (id, url, extra = {}) => ({ id, title: 'Software Engineer', company: 'Acme Example', url, sources: [{ source: 'gh:x/y', url }], description: 'Category: Software', location: '', cs: true, type: 'Full-time', postedAt: new Date(clock - 864e5).toISOString(), ...extra });
  const jobs = [
    mkJob('us-old', 'https://jobs.smartrecruiters.com/acme/1000001', { location: 'Austin, TX', postedAt: new Date(clock - 5 * 864e5).toISOString() }),
    mkJob('in-full', 'https://jobs.smartrecruiters.com/acme/1000002', { location: 'Pune, India' }),
    mkJob('in-intern', 'https://jobs.smartrecruiters.com/acme/1000003', { location: 'Bengaluru, India', type: 'Internship', level: 'Intern', title: 'Software Engineering Intern' }),
    mkJob('gh', 'https://job-boards.greenhouse.io/acme/jobs/2000001', { location: 'Austin, TX' }),
    mkJob('ash1', 'https://jobs.ashbyhq.com/acme/11111111-1111-1111-1111-111111111111', { location: 'Austin, TX' }),
    mkJob('ash2', 'https://jobs.ashbyhq.com/acme/22222222-2222-2222-2222-222222222222', { location: 'Austin, TX' }),
    mkJob('yc', 'https://www.ycombinator.com/companies/acme/jobs/abc-x', { location: 'Pune, India' }),
    mkJob('closed', 'https://jobs.smartrecruiters.com/acme/1000009', { location: 'Pune, India', closedAt: new Date(clock).toISOString() }),
    mkJob('notcs', 'https://jobs.smartrecruiters.com/acme/1000010', { location: 'Pune, India', cs: false, title: 'Staff Nurse' }),
    mkJob('has', 'https://jobs.smartrecruiters.com/acme/1000011', { location: 'Pune, India', description: long('build') }),
  ];
  answers['https://api.smartrecruiters.com/v1/companies/acme/postings/1000003'] = { jobAd: { sections: { jobDescription: { text: long('build the intern project') } } } };
  answers['https://api.smartrecruiters.com/v1/companies/acme/postings/1000002'] = Object.assign(new Error('HTTP 429'), { status: 429 });
  answers['https://api.smartrecruiters.com/v1/companies/acme/postings/1000001'] = Object.assign(new Error('HTTP 404'), { status: 404 });
  answers['https://boards-api.greenhouse.io/v1/boards/acme/jobs/2000001'] = { content: 'Too short.' };
  answers['https://api.ashbyhq.com/posting-api/job-board/acme'] = { jobs: [{ id: '11111111-1111-1111-1111-111111111111', descriptionPlain: long('run the Ashby side') }, { id: '22222222-2222-2222-2222-222222222222', descriptionPlain: long('run the other Ashby side') }] };
  const applied = []; let paused = false;
  const reader = new FT.TextReader({ jobs: () => jobs, now: () => clock, work: () => ['India'], paused: () => paused, cap: 6,
    get: async u => { calls.push(u); const a = answers[u]; if (a instanceof Error) throw a; if (!a) throw Object.assign(new Error('HTTP 500'), { status: 500 }); return a; },
    apply: (j, got) => { applied.push(j.id); j.description = `${got.text}\n\n${j.description}`; } });
  const order = reader.candidates().map(c => c.j.id);
  check('step 16, queue: in or near the person\'s country first, internships first, then newest; never a role taken down, outside computing, with text already, or with no route (YC)', order.join() === 'in-intern,in-full,gh,ash1,ash2,us-old', order.join());
  const s1 = await reader.step(); clock += 1000; const s2 = await reader.step(); clock += 1000; const s3 = await reader.step();
  check('step 16, queue: the first read is the internship in India; the next SmartRecruiters role waits for its host\'s gap, so another host is asked meanwhile', s1?.id === 'in-intern' && s1.r === 'read' && s2?.id === 'gh' && s2.r === 'short' && s3?.id === 'ash1' && s3.r === 'read' && calls.length === 3, JSON.stringify([s1, s2, s3, calls]));
  clock += 1000; const s4 = await reader.step();
  check('step 16, queue: a whole board read for one role serves its other roles: one request for two Ashby roles', s4?.id === 'ash2' && s4.r === 'read' && calls.filter(u => /ashbyhq/.test(u)).length === 1, JSON.stringify(s4));
  check('step 16, read: the text reaches the role (and the stub is kept), and the role is read again by the store', applied.join() === 'in-intern,ash1,ash2' && /intern project/.test(jobs[2].description) && jobs[2].textFetch.r === 'read' && jobs[2].textFetch.via === 'smartrecruiters' && FT.lacksText(jobs[2]) === false);
  clock += FT.READ_GAP_MS; const s5 = await reader.step();
  check('step 16, back-off: "too many requests" notes the role as failed and rests the host; a too-short answer is never tried again', s5?.id === 'in-full' && s5.r === 'failed' && jobs[1].textFetch.n === 1 && /429/.test(jobs[1].textFetch.why) && jobs.find(j => j.id === 'gh').textFetch.r === 'short' && !FT.due(jobs.find(j => j.id === 'gh').textFetch, clock + 30 * 864e5));
  clock += FT.READ_GAP_MS; const s6 = await reader.step();
  check('step 16, back-off: while the host rests nothing else is asked of it', s6 === null && calls.length === 4, JSON.stringify([s6, calls.length]));
  clock += 31 * 60e3; reader.list = null; const s7 = await reader.step();
  check('step 16, gone: a posting its platform no longer has is noted and left alone for good', s7?.id === 'us-old' && s7.r === 'gone' && !FT.due(jobs[0].textFetch, clock + 99 * 864e5));
  check('step 16, retry: a failed role is due again after a day, then after three days, then given up', !FT.due({ r: 'failed', n: 1, at: new Date(clock).toISOString() }, clock + 23 * 36e5) && FT.due({ r: 'failed', n: 1, at: new Date(clock).toISOString() }, clock + 864e5) && !FT.due({ r: 'failed', n: 2, at: new Date(clock).toISOString() }, clock + 2 * 864e5) && FT.due({ r: 'failed', n: 2, at: new Date(clock).toISOString() }, clock + 3 * 864e5) && !FT.due({ r: 'failed', n: 3, at: new Date(clock).toISOString() }, clock + 99 * 864e5));
  clock += 864e5 + FT.READ_GAP_MS; reader.list = null; answers['https://api.smartrecruiters.com/v1/companies/acme/postings/1000002'] = { jobAd: { sections: { jobDescription: { text: long('do the full-time work') } } } };
  const dayCalls = calls.length; reader.d.cap = 1; paused = true; const sp = await reader.step(); paused = false;
  const s8 = await reader.step(); clock += FT.READ_GAP_MS; const s9 = await reader.step();
  check('step 16, pause and cap: nothing while paused; a new day starts the count again, and the daily cap stops it', sp === null && s8?.id === 'in-full' && s8.r === 'read' && jobs[1].textFetch.n === 2 && s9 === null && calls.length === dayCalls + 1 && reader.counts().requestsToday === 1, JSON.stringify([sp, s8, s9, reader.counts()]));
  const cn = reader.counts();
  check('step 16, counts: roles still without text, how many a route can read, how many were read today', cn.lacking === 3 && cn.readable === 0 && cn.readToday === 1, JSON.stringify(cn));

  // the store reads the role again when its text arrives
  const { dir: d16 } = await makeData();
  try {
    const st = new Store(d16); await st.load();
    const { job } = st.ingest({ source: 'gh:example/list', title: 'Backend Engineer', company: 'Acme Example', url: 'https://jobs.smartrecruiters.com/acme/1000099', location: 'Pune, India', description: 'Category: Software\nTerms: Summer 2027', postedAt: new Date().toISOString(), precision: 'date' });
    const before = { skills: job.skills.length, rd: FT.lacksText(job) };
    st.rereadText(job, { text: 'About the role\nYou will build the payments backend with the rest of the engineering team, from the design to production.\nRequirements\n• 2+ years of experience with Go and PostgreSQL\n• Comfortable with Kubernetes and AWS\n• Clear writing and a habit of asking questions every day.\nYou will pair with an engineer in your first weeks and own a small part of the product by the end of your first month.' });
    check('step 16, store: the arrived text is read like a new posting: skills, years and "text read", the list\'s own lines kept after it', before.rd === true && FT.lacksText(job) === false && ['Go', 'PostgreSQL', 'Kubernetes', 'AWS'].every(n => job.skills.some(s => s.name === n)) && job.yearsMin === 2 && /Terms: Summer 2027$/.test(job.description) && job.terms.includes('Summer 2027'), JSON.stringify({ before, skills: job.skills.map(s => s.name), y: job.yearsMin }));
    const { job: an } = st.ingest({ source: 'gh:example/list', title: 'Analyst', company: 'Acme Example', url: 'https://jobs.smartrecruiters.com/acme/1000098', location: 'Pune, India', description: 'Category: Software', postedAt: new Date().toISOString(), precision: 'date' });
    const was = an?.cs;
    st.rereadText(an, { text: 'About the role\nYou will care for patients on the ward as a registered nurse and keep their records.\nRequirements\n• A nursing licence and two years on a hospital ward\n• Calm under pressure, kind to patients and their families every single day.\nYou will work shifts on the ward, give medicines, and teach new nurses how the ward runs over their first months.' });
    check('step 16, store: the list\'s "Category: Software" no longer speaks for a role once its own text is there: a plain "Analyst" whose posting is about nursing is no longer read as computing work', was === true && an.cs !== true && !/Category:/.test(an.description), JSON.stringify({ was, now: an?.cs, why: an?.csWhy }));
  } finally { await removeDir16(d16); }
}
async function removeDir16(d) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { } }

// ---------------------------------------------------------------- the smaller person rules (R-4.5-15, 16, 18, R-4.5-07, R-4.1-16, R-4.6-15)
{
  const PO = await import('../src/posting.mjs'); const OC = await import('../public/outcome.mjs'); const EN = await import('../src/enrich.mjs'); const FI = await import('../public/filters.mjs');
  const NOW = Date.parse('2026-12-11T12:00:00Z');
  const body = (lines, extra = '') => `About the role\nYou will build services with the platform team every day and ship to customers often, from the first design to production.\nRequirements\n${lines.map(l => `• ${l}`).join('\n')}\n• Clear writing and a habit of asking questions, and a wish to learn more every week.${extra}`;
  const role = (title, lines, more = {}) => ({ id: 'r-' + title.length + lines.join().length, title, company: 'Acme Example', location: 'Pune, India', type: title.match(/intern/i) ? 'Internship' : 'Full-time', level: title.match(/intern/i) ? 'Intern' : 'Entry', cs: true, specialty: 'Software Engineering', skills: [], description: body(lines), ...more });
  const out = (job, profile, fp = null) => OC.outcomeOf(job, PO.readPosting(job), OC.personOf(profile, fp, NOW));
  const india = { country: 'India', gradYear: 2027, degree: 'bachelor', yearsExp: 0, skills: ['Python'] };

  // R-4.5-15 grades
  const gpa = role('Software Engineering Intern', ['Minimum 3.0 GPA (required)', 'Python and SQL']);
  const cg = role('Software Engineer', ['Minimum 8.0 CGPA', 'Python and SQL']);
  const pct = role('Software Engineer', ['60% throughout in 10th, 12th and graduation', 'Python and SQL']);
  const prefer = role('Software Engineer', ['A CGPA of 8.5 or above is preferred', 'Python and SQL']);
  const travel = role('Software Engineer', ['Must be able to travel up to 50% of the time', 'Python and SQL']);
  check('R-4.5-15 reading: a stated GPA, CGPA or percentage with its scale and quote; a preference marked; travel percentages are not grades', PO.readPosting(gpa).gr?.v === 3 && PO.readPosting(gpa).gr.s === 4 && PO.readPosting(cg).gr?.v === 8 && PO.readPosting(cg).gr.s === 10 && PO.readPosting(pct).gr?.v === 60 && PO.readPosting(pct).gr.s === 100 && PO.readPosting(prefer).gr?.p === 1 && !PO.readPosting(travel).gr, JSON.stringify([PO.readPosting(gpa).gr, PO.readPosting(cg).gr, PO.readPosting(pct).gr, PO.readPosting(prefer).gr, PO.readPosting(travel).gr]));
  check('R-4.5-15 the person: the grade on the profile\'s degree line, never a school line', OC.gradeOfProfile({ education: ['Class XII, CBSE, 2023, 92%', 'B.Tech Computer Science, Example University, 2023–2027, 7.2/10'] })?.v === 7.2 && OC.gradeOfProfile({ education: ['BS Computer Science, Example College, GPA 3.4'] })?.s === 4 && OC.gradeOfProfile({ education: ['B.E., Example Institute, 2027, 78%'] })?.s === 100 && OC.gradeOfProfile({ education: ['Class X, ICSE, 95%'] }) === null);
  const mine = g => ({ ...india, education: [`B.Tech, Example University, 2023–2027, ${g}`] });
  const o1 = out(cg, mine('7.2/10')), o2 = out(cg, mine('8.6/10')), o3 = out(pct, mine('7.2/10')), o4 = out(prefer, mine('7.2/10')), o5 = out(cg, india);
  check('R-4.5-15: same scale and below is set aside, quoting both; at or above says nothing', o1.o === 'aside' && o1.rule === 'grades' && /Asks for a CGPA of at least 8 out of 10: “Minimum 8\.0 CGPA”\. Your profile shows a CGPA of 7\.2 out of 10\./.test(o1.why) && o2.o !== 'aside' && !(o2.open || []).some(x => x.f === 'grades'), JSON.stringify([o1.why, o2.o]));
  check('R-4.5-15: scales that differ, or a grade only preferred, is a Close call for the person, never a set-aside', o3.o === 'close' && /^Asks for at least 60%.*your profile shows a CGPA of 7\.2 out of 10\.$/.test(o3.open[0].line) && o4.o === 'close' && /^Prefers a CGPA of at least 8\.5/.test(o4.open[0].line), JSON.stringify([o3.open, o4.open]));
  check('R-4.5-15: no grade on the profile says nothing on the role, and asks once for the grade (the banner)', o5.o === 'fit' && o5.need.includes('grade') && !(o5.open || []).length, JSON.stringify(o5));
  // (the merge with Reading the person) the structured education entries are read where the profile has them
  const PSg = await import('../public/person.mjs'); const ent = education => ({ education, entries: PSg.entriesFor({ education }, null, NOW) });
  const ge1 = OC.gradeOfProfile(ent(['Class XII, CBSE, 2023, 92%', 'B.Tech Computer Science, Example University, 2023–2027, 7.2/10']));
  const ge2 = OC.gradeOfProfile(ent(['B.Tech Computer Science, Example University, 2019–2023, 7.2/10', 'M.Tech Computer Science, Example Institute, 2024–2026, 8.9/10']));
  const ge3 = OC.gradeOfProfile(ent(['Sunrise Public School, 2023, 91%', 'B.Tech Computer Science, Example University, 2023–2027']));
  const ge4 = OC.gradeOfProfile({ education: ['B.Tech, Example University, 2023–2027, 7.2/10'], entries: { education: [{ id: 'education:0', line: 'B.Tech, Example University, 2023–2027, 7.2/10', level: 'Bachelor', grade: '8.4/10' }] } });
  check('R-4.5-15 the person, from the structured entries: the highest degree\'s grade, never a school\'s, and the entry\'s grade over its text', ge1?.v === 7.2 && ge1.s === 10 && ge2?.v === 8.9 && ge3 === null && ge4?.v === 8.4, JSON.stringify([ge1, ge2, ge3, ge4]));

  // R-4.5-16 start date
  const asap = role('Software Engineer', ['Python and SQL', 'Immediate joiners preferred']);
  const s1 = out(asap, india), s2 = out(asap, { ...india, gradYear: 2024, yearsExp: 2 }), s3 = out({ ...asap, title: 'Software Engineering Intern', type: 'Internship', level: 'Intern' }, india), s4 = out(asap, { ...india, gradYear: '' });
  check('R-4.5-16: "immediate joiners" on a full-time role is a Close call for a student, never set aside', s1.o === 'close' && s1.open[0].f === 'start' && /^Asks to start now: “Immediate joiners preferred”; you graduate in 2027\.$/.test(s1.open[0].line), JSON.stringify(s1.open));
  check('R-4.5-16: nothing for someone who has graduated, for an internship, or with no graduation year on the profile', s2.o === 'fit' && s3.o === 'fit' && !(s4.open || []).some(x => x.f === 'start'), JSON.stringify([s2.o, s3.o, s4.open]));
  check('R-4.5-16 reading: "join within 15 days" counts; a 60-day notice period does not', !!PO.readPosting(role('Software Engineer', ['Python', 'Able to join within 15 days'])).sn && !PO.readPosting(role('Software Engineer', ['Python', 'Notice period of 60 days'])).sn);

  // R-4.5-18 programmes
  const ret = role('Software Engineer Returnship', ['Python and SQL']);
  const vet = role('Software Engineer', ['Python and SQL'], { description: body(['Python and SQL'], '\nThis program is designed for transitioning service members and veterans.') });
  const eeo = role('Software Engineer', ['Python and SQL'], { description: body(['Python and SQL'], '\nWe consider all applicants without regard to protected veteran status, and our Affirmative Action Plan for veterans is available on request.') });
  const sch = role('Software Apprentice (School Leavers)', ['Python basics'], { type: 'Apprenticeship', description: body(['Python basics'], '\nYou must not already hold a university degree.') });
  const r1 = out(ret, india), r2 = out(ret, { ...india, gradYear: 2015, yearsExp: 8 }), r3 = out(ret, { country: 'India', experience: ['Engineer at Example Co, 2016 to 2024'] }), v1 = out(vet, india), v2 = out(eeo, india), sc1 = out(sch, { ...india, gradYear: 2022, yearsExp: 1 }), sc2 = out(sch, india);
  check('R-4.5-18: a returnship is set aside for someone with 0 years of paid work, and says nothing when the years are not known', r1.o === 'aside' && r1.rule === 'programme' && /^A returnship, for people coming back after a career break: “Software Engineer Returnship”\. You have 0 years of paid work\.$/.test(r1.why) && r2.rule !== 'programme' && r3.rule !== 'programme', JSON.stringify([r1.why, r2.rule, r3.rule]));
  check('R-4.5-18: a veterans\' programme is a Close call; the equal-opportunity paragraph\'s "veterans" is not a programme', v1.o === 'close' && v1.open[0].f === 'programme' && /^A programme for veterans/.test(v1.open[0].line) && v2.o === 'fit', JSON.stringify([v1.open, v2.o]));
  check('R-4.5-18: a school-leaver programme that rules out graduates is set aside for someone who holds a degree; a student is not ruled out', sc1.o === 'aside' && sc1.rule === 'programme' && /school leavers/.test(sc1.why) && !(sc2.rules || []).includes('programme'), JSON.stringify([sc1.why, sc2.rule]));

  // R-4.5-07 New Grad titles and Indian wording
  const ng = role('Software Engineer, New Grad 2027', ['Python and SQL']); const ng2 = role('Software Engineer - New Grad (2027 Start)', ['Python and SQL']);
  const g1 = out(ng, { ...india, gradYear: 2026 }), g2 = out(ng, { ...india, gradYear: 2025 }), g3 = out(ng, india);
  check('R-4.5-07: "New Grad 2027" for a 2026 graduate is a Close call; for a 2025 graduate it is set aside; a 2027 graduate fits; a start year is not a graduation year', g1.o === 'close' && /^A 2027 new-grad role; you graduated in 2026\.$/.test(g1.open[0].line) && g2.o === 'aside' && g2.rule === 'gradyear' && g3.o === 'fit' && !PO.readPosting(ng2).gy, JSON.stringify([g1.open, g2.why, g3.o, PO.readPosting(ng2).gy]));
  check('R-4.5-07 reading: "2026 batch", "batch of 2025", "2025/2026 passouts", "Year of passing: 2026" name graduation years; "batch processing" does not', ['Open to the 2026 batch only', 'Freshers from the batch of 2025', '2025/2026 passouts can apply', 'Year of passing (YOP): 2026'].map(t => (PO.gradYearsOf(t) || []).join()).join('|') === '2026|2025|2025,2026|2026' && PO.gradYearsOf('Build batch processing jobs on 2026 data') === null, ['Open to the 2026 batch only', 'Freshers from the batch of 2025', '2025/2026 passouts can apply', 'Year of passing (YOP): 2026'].map(t => JSON.stringify(PO.gradYearsOf(t))).join(' '));

  // R-4.1-16 pay
  const pay = t => EN.extractPay(t)?.s || '';
  check('R-4.1-16: pay is read from the pay part, never from a perk (meal stipend, fertility HRA); ranges written with a long dash or "200, 000" keep both figures', pay('Benefits\n• $1.5K monthly meal stipend\n• Fertility HRA (up to $10,000 per year)') === '' && /^\$28 - \$45/.test(pay('Compensation\nThe hourly pay for this internship is $28 — $45 an hour.')) && pay('Salary range: £150,000 - £200, 000 a year') === '£150,000 - £200,000 a year' && /^\$152,405 - \$179,300 USD$/.test(pay('Annual Salary\n$152,405 — $179,300 USD')), JSON.stringify([pay('Benefits\n• $1.5K monthly meal stipend'), pay('Compensation\nThe hourly pay for this internship is $28 — $45 an hour.'), pay('Salary range: £150,000 - £200, 000 a year'), pay('Annual Salary\n$152,405 — $179,300 USD')]));
  check('R-4.1-16: a funding round is never pay, and a posting that states none has none', pay('We raised $40M in our Series B led by Example Ventures.') === '' && pay(body(['Python'])) === '');

  // R-4.6-15 place filter switch
  const jobs = [{ id: 'a', country: 'India', countries: ['India'], title: 'x', company: 'c', sources: [] }, { id: 'b', country: 'Unknown', countries: [], title: 'y', company: 'c', sources: [] }, { id: 'c', country: 'Germany', countries: ['Germany'], title: 'z', company: 'c', sources: [] }];
  const pick = f => jobs.filter(j => FI.matches(j, FI.normalizeFilters(f), { tracking: {} })).map(j => j.id).join();
  check('R-4.6-15: "include roles that don\'t say where they are" is on by default; off, a country filter keeps only roles that name it, and no country filter keeps only roles that say where; a view saved before the switch keeps what it showed', FI.EMPTY_FILTERS.placeUnknown === true && pick({ countries: ['India'], placeUnknown: true }) === 'a,b' && pick({ countries: ['India'], placeUnknown: false }) === 'a' && pick({ countries: ['India'] }) === 'a' && pick({ placeUnknown: false }) === 'a,c' && pick({}) === 'a,b,c', [pick({ countries: ['India'], placeUnknown: true }), pick({ countries: ['India'], placeUnknown: false }), pick({ placeUnknown: false }), pick({ countries: ['India'] })].join(' | '));
}

// Reading the person (RULES.md 4.4, build step 14), part 1: the résumé reader's fixes, on made-up résumés only
{
  const { parseResume, SKILL_BOUND } = await import('../src/resume.mjs');
  const PS = await import('../public/person.mjs'); const F = await import('../src/fit.mjs'); const O = await import('../public/outcome.mjs'); const { SKILLS } = await import('../public/skills.mjs');
  const cv = (proj, more = '') => `Asha Verma\nFinal-year B.Tech IT student\nasha@example.com | +91 98765 43210\n\nEDUCATION\nB.Tech in Information Technology, Northwind Institute of Technology, Pune  2023 - 2027\nClass XII (CBSE), Sunrise Public School, 2023, 91%\n\nPROJECTS\n${proj}\n\nEXPERIENCE\nSoftware Intern, Contoso Labs, Remote  May 2025 - Jul 2025\n- Wrote tests.\n${more}\nSKILLS\nLanguages: Python, Kotlin, Dart, SQL\nTools: Git, Docker`;
  const names = r => r.skills.map(s => s.name);
  // R-4.4-02: "Name | stack" is a project with its stack; its name and year are never skills
  const a = parseResume(cv('Pocket Budget | Flutter, Dart, Firebase\n- Built an expense tracker app for Android and iOS.\nOrder API | Kotlin, FastAPI, PostgreSQL, Docker\n- A REST service with JWT auth.'));
  check('R-4.4-02: "Pocket Budget | Flutter, Dart, Firebase" is a project with that stack, and so is "Order API | Kotlin, FastAPI, ..."', a.projects.map(p => `${p.name}:${p.stack.join('/')}`).join(' ') === 'Pocket Budget:Flutter/Dart/Firebase Order API:Kotlin/FastAPI/PostgreSQL/Docker', JSON.stringify(a.projects));
  check('R-4.4-02: a project\'s name is never a skill', !names(a).includes('Pocket Budget') && !names(a).includes('Order API'), names(a).join());
  const e = parseResume(cv('Pocket Budget | Flutter, Dart, Firebase | 2025\n- Built an expense tracker app.'));
  check('R-4.4-02: a trailing year is the project\'s year, never a skill', e.projects[0]?.name === 'Pocket Budget' && e.projects[0]?.year === '2025' && e.projects[0]?.stack.join() === 'Flutter,Dart,Firebase' && !names(e).includes('2025'), JSON.stringify([e.projects, names(e)]));
  const h = parseResume(cv('Pocket Budget – Flutter, Dart, Firebase\n- Built an expense tracker app.'));
  check('R-4.4-02: a spaced en dash splits a project from its stack too', h.projects[0]?.name === 'Pocket Budget' && h.projects[0]?.stack.length === 3 && !names(h).some(n => /Pocket/.test(n)), JSON.stringify(h.projects));
  const f = parseResume(cv('Weather Watch\nFlutter, Dart, Firebase\n- A stack line under its project.'));
  check('R-4.4-02: a bare list under a project is still its stack line', f.projects[0]?.name === 'Weather Watch' && f.projects[0]?.stack.join() === 'Flutter,Dart,Firebase', JSON.stringify(f.projects));
  const g = parseResume(cv('Chat Board\nReact | Node.js\n- A stack line whose left side is a technology.'));
  check('R-4.4-02: "React | Node.js" (a technology on the left) is a stack line, not a project named React', g.projects.length === 1 && g.projects[0].name === 'Chat Board' && g.projects[0].stack.join() === 'React,Node.js', JSON.stringify(g.projects));
  check('R-4.4-02: other layouts unchanged ("Name (stack)", "Name - stack", "Tech:" line)', ['Pocket Budget (Flutter, Dart, Firebase)\n- x.', 'Pocket Budget - Flutter, Dart\n- x.', 'Pocket Budget\nTech: Flutter, Dart, Firebase\n- x.'].every(t => { const r = parseResume(cv(t)); return r.projects[0]?.name === 'Pocket Budget' && r.projects[0].stack.includes('Flutter'); }));
  check('R-4.4-02: each skill says where it came from', a.skills.find(s => s.name === 'Kotlin')?.from === 'list' && a.skills.find(s => s.name === 'Flutter')?.from === 'projects', JSON.stringify(a.skills.map(s => [s.name, s.from])));
  // R-4.4-04: a school-leaving year is never the graduation year
  check('R-4.4-04: the graduation year is the degree\'s, not Class XII\'s', a.gradYear === 2027 && a.degree === 'Bachelor' && a.degreeInProgress === 'Bachelor', `${a.gradYear} ${a.degree} ${a.degreeInProgress}`);
  const school = parseResume('Meera Nair\nAspiring developer\nmeera@example.com\nKochi, India\n\nEDUCATION\nClass XII (CBSE), Sunrise Public School, 2023, 91%\n\nSKILLS\nPython, HTML, CSS');
  check('R-4.4-04: with only Class XII listed, there is no graduation year, and the read-back says so', school.gradYear === null && school.degree === 'School' && school.missing.some(m => /graduation year/.test(m)), JSON.stringify([school.gradYear, school.missing]));
  // R-4.4-05: one student rule
  check('R-4.4-05: a student graduates after this year, or this year until 31 July', PS.isStudent(2027, Date.parse('2026-12-11')) && !PS.isStudent(2026, Date.parse('2026-12-11')) && PS.isStudent(2026, Date.parse('2026-07-31T12:00:00')) && !PS.isStudent(2026, Date.parse('2026-08-01T12:00:00')) && !PS.isStudent(null));
  // no silent skill cap: every skill a long résumé lists is kept
  const many = Object.values(SKILLS).flat().filter(s => s.length > 2 && !/^[A-Z]$/.test(s)).slice(0, 140);
  const big = parseResume(`Sam Lee\nDeveloper\nsam@example.com\n\nSKILLS\n${many.join(', ')}`);
  check('R-4.4-02: no silent cap: a résumé listing 140 skills keeps them all (the old reader kept 80)', big.skills.length >= 130 && !big.cut && SKILL_BOUND >= 1000, `${big.skills.length} kept`);
  // R-4.4-06: country from the phone's code, else a "City, Country" line at the top; never from an email ending
  check('R-4.4-06: country from the phone\'s international code, with its source', a.country === 'India' && a.countryFrom === 'phone' && a.read.find(x => x.k === 'country')?.from === 'your phone number (+91)', JSON.stringify(a.read.find(x => x.k === 'country')));
  const us = parseResume('Li Wei\nMS student\nli@example.com | +1 415 555 0100\nSan Francisco, USA\n\nEDUCATION\nM.S. in Computer Science, Test University, 2025 - 2027\n\nSKILLS\nPython, Spark');
  check('R-4.4-06: +1 gives nothing (US and Canada share it); the "San Francisco, USA" line at the top does', us.country === 'United States' && us.countryFrom === 'contact', `${us.country} ${us.countryFrom}`);
  const none = parseResume('Li Wei\nMS student\nli@iitb.ac.in | +1 415 555 0100\n\nEDUCATION\nM.S. in Computer Science, Indian Institute of Technology Bombay, Mumbai, India, 2025 - 2027\n\nSKILLS\nPython, Spark');
  check('R-4.4-06: never from an email ending or the school\'s place', none.country === '' && none.missing.includes('country'), `"${none.country}"`);
  check('R-4.4-06: the country is one of the facts, so changing it builds the fit profile again', F.factsHash({ skills: ['Go'], country: 'India' }) !== F.factsHash({ skills: ['Go'], country: 'Germany' }));
  // R-4.4-03: structured entries saved beside the text lines; years counted from ticked jobs
  check('R-4.4-03: the reader gives an entry per line: project stacks, the internship flag and months, the education level and end year', a.entries.projects[0].stack.join() === 'Flutter,Dart,Firebase' && a.entries.jobs[0].internship && a.entries.jobs[0].months === 3 && !a.entries.jobs[0].counted && a.entries.education[0].level === 'Bachelor' && a.entries.education[0].end === 2027 && a.entries.education[0].inProgress && a.entries.education[0].subject === 'Information Technology', JSON.stringify(a.entries));
  const old = { experience: ['Backend Developer, Fabrikam (Jan 2021 – Dec 2026)', 'Cashier, Corner Shop (Jan 2017 – Dec 2019)', 'Software Intern, Contoso (May 2016 – Jul 2016, 3 months)', 'Treasurer, ACM Student Chapter (Jan 2015 – Dec 2015)'], education: ['BSc Computer Science, University of Leeds, 2016–2019'], projects: ['Order API (2024) · Kotlin, FastAPI'] };
  const m = PS.entriesFor(old);
  check('R-4.4-03: an older profile\'s text lines are read into entries (migration)', m.jobs.length === 4 && m.jobs[0].role === 'Backend Developer' && m.jobs[0].org === 'Fabrikam' && m.jobs[0].months === 72 && m.jobs[2].internship && m.jobs[3].activity && m.education[0].end === 2019 && m.education[0].level === 'Bachelor' && m.projects[0].name === 'Order API' && m.projects[0].year === '2024' && m.projects[0].stack.join() === 'Kotlin,FastAPI', JSON.stringify(m));
  const y0 = PS.yearsOf(m.jobs, Date.parse('2026-12-11'));
  check('R-4.4-03: years count jobs, not internships or club posts (6 + 3 years)', y0.years === 9 && y0.counted.length === 2 && y0.internships.length === 1 && y0.clubs.length === 1, JSON.stringify([y0.years, y0.months]));
  m.jobs[1].counted = false; // the person unticks the cashier job
  const kept = PS.entriesFor(old, m);
  check('R-4.4-03: unticking a job leaves it out, and the tick stays on its unchanged line', !kept.jobs[1].counted && PS.yearsOf(kept.jobs, Date.parse('2026-12-11')).years === 6, JSON.stringify(kept.jobs[1]));
  const edited = PS.entriesFor({ ...old, experience: ['Senior Backend Developer, Fabrikam (Jan 2021 – Dec 2026)', ...old.experience.slice(1)] }, kept);
  check('R-4.4-03: an edited line is read again from its words; the others keep their entries', edited.jobs[0].role === 'Senior Backend Developer' && edited.jobs[0].counted && !edited.jobs[1].counted, JSON.stringify(edited.jobs.slice(0, 2)));
  check('R-4.4-03: overlapping jobs count once', PS.yearsOf(PS.entriesFor({ experience: ['A, X (Jan 2020 – Dec 2021)', 'B, Y (Jan 2021 – Dec 2022)'] }).jobs).years === 3);
  // R-4.4-04 (2026-12-11, the shape of a real résumé, made-up values): an education table of three rows (the degree, Class XII, Class X),
  // with years as ranges and as single years, a CGPA and percentages, and a board in the school column. Each row is its
  // own entry; none borrows a year, a school or a grade from another row.
  { const head = ['Asha Example', 'asha@example.com', '', 'EXPERIENCE', 'Software Intern, Northwind (May 2025 - Jul 2025)', '', 'EDUCATION'];
    const tail = ['', 'SKILLS', 'Python, SQL'];
    const shapes = {
      tabs: ['Degree\tInstitute / Board\tYear\tCGPA / %', 'B.Tech in Information Technology\tNorthwind Institute of Technology\t2023 - 2027\t3.41/4', 'Class XII\tCBSE\t2021 - 2023\t81.60%', 'Class X\tCISCE\t2021\t92.17%'],
      'a row with an empty cell': ['Degree\tInstitute / Board\tYear\tCGPA / %', 'B.Tech in Information Technology\tNorthwind Institute of Technology\t2023 - 2027\t3.41/4', 'Class XII\tCBSE\t2021 - 2023', 'Class X\tCISCE\t2019 - 2020\t92.17%'],
      'spaces for columns': ['Degree        Institute / Board        Year        CGPA / %', 'B.Tech in Information Technology        Northwind Institute of Technology        2023 - 2027        3.41/4', 'Class XII        CBSE        2021 - 2023        81.60%', 'Class X        CISCE        2019 - 2020        92.17%'],
      'school lines': ['Northwind Institute of Technology 2023 – 2027', 'B.Tech in Information Technology | CGPA: 3.41/4', 'Sunrise Public School 2021 – 2023', 'Class XII, CBSE: 81.60%', 'Hillside High School 2019 – 2020', 'Class X, CISCE: 92.17%'],
    };
    for (const [name, rows] of Object.entries(shapes)) {
      const r = parseResume([...head, ...rows, ...tail].join('\n')); const [deg, xii, x] = r.education;
      const ok = r.education.length === 3 && deg.level === 'Bachelor' && deg.start === 2023 && deg.end === 2027 && deg.grade === '3.41/4' && /Northwind Institute/.test(deg.school)
        && xii.level === 'School' && /XII/.test(xii.degree) && xii.end === 2023 && !/Northwind/.test(xii.school) && x.level === 'School' && /Class X\b/.test(x.degree) && !/Northwind|Sunrise/.test(x.school) && !(x.start && x.start < 2019);
      check(`R-4.4-04: an education table (${name}) gives one entry per row, none borrowing from another`, ok, JSON.stringify(r.education));
      check(`R-4.4-04: ...(${name}) the degree is the bachelor's, the graduation year its end year (2027), and the grade rule reads the degree's grade`, r.degree === 'Bachelor' && r.gradYear === 2027 && O.gradeOfProfile({ entries: r.entries })?.v === 3.41, `${r.degree} ${r.gradYear} ${JSON.stringify(O.gradeOfProfile({ entries: r.entries }))}`);
    }
    const sm = parseResume([...head, ...shapes['a row with an empty cell'], ...tail].join('\n'));
    check('R-4.4-04: a row with its grade cell empty keeps its own board and years and takes no grade', sm.education[1].school === 'CBSE' && sm.education[1].start === 2021 && sm.education[1].grade === '' && sm.education[2].start === 2019 && sm.education[2].end === 2020, JSON.stringify(sm.education)); }
  // the lines Profile keeps: a school of two parts stays whole; a board's bare mark is a grade; LinkedIn's subject
  check('R-4.4-04: "B.Tech in IT, Example Institute of Technology, Northfield University, 2023–2027, 3.41/4" keeps the school whole', PS.eduOf('B.Tech in Information Technology, Example Institute of Technology, Northfield University, 2023–2027, 3.41/4').school === 'Example Institute of Technology, Northfield University');
  check('R-4.4-04: "CBSE, Sunrise Public School, 2020–2022, 81.60": 81.60 is the grade, not part of the school', (e => e.grade === '81.60' && e.school === 'Sunrise Public School')(PS.eduOf('CBSE, Sunrise Public School, 2020–2022, 81.60')));
  check('R-4.4-04: "Bachelor of Technology, Information Technology" (LinkedIn) is in Information Technology', PS.subjectOf('Bachelor of Technology, Information Technology') === 'Information Technology');
  // Profile's entry editor and the agent's entry changes (public/person.mjs editEntry): the line follows the fields,
  // the id stays, education reads newest first, and only an entry's own fields can be set
  { const p0 = { education: ['B.Tech in Information Technology, Northwind Institute, 2019–2027, 3.41/4'], experience: [], projects: [] }; p0.entries = PS.entriesFor(p0);
    const c1 = PS.editEntry(p0, 'education', 'change', 'education:0', { start: 2023 });
    check('entries: changing a year rewrites the line and keeps the id', c1.lines[0] === 'B.Tech in Information Technology, Northwind Institute, 2023–2027, 3.41/4' && c1.entry.id === 'education:0' && c1.entries.education[0].start === 2023, JSON.stringify(c1.lines));
    const p1 = { ...p0, education: c1.lines, entries: c1.entries };
    const a1 = PS.editEntry(p1, 'education', 'add', '', { level: 'Master', subject: 'Data Science', school: 'Example University', start: 2027, end: 2029, inProgress: true });
    const a2 = PS.editEntry({ ...p1, education: a1.lines, entries: a1.entries }, 'education', 'add', '', { level: 'School:12', school: 'CBSE', end: 2023, grade: '81.60%' });
    check('entries: a master\'s and Class XII added, newest first, each with a new id, and read back the same from their lines', a2.lines.join(' | ') === "Master's in Data Science, Example University, 2027–2029 | B.Tech in Information Technology, Northwind Institute, 2023–2027, 3.41/4 | Class XII, CBSE, 2023, 81.60%" && a2.entries.education.map(e => e.id).join() === 'education:1,education:0,education:2' && PS.entriesFor({ ...p1, education: a2.lines, entries: a2.entries }).education.map(e => e.id).join() === 'education:1,education:0,education:2', a2.lines.join(' | '));
    const p2 = { ...p1, education: a2.lines, entries: a2.entries };
    check('entries: the degree and graduation year come from the highest degree, never the school row', PS.topEducation(a2.entries.education).top.level === 'Master' && PS.topEducation(a2.entries.education).forYear.level !== 'School');
    const rm = PS.editEntry(p2, 'education', 'remove', 'education:1');
    check('entries: removing one leaves the others and their ids', rm.lines.length === 2 && rm.entries.education.map(e => e.id).join() === 'education:0,education:2');
    const bad = [() => PS.editEntry(p2, 'education', 'change', 'education:0', { email: 'x@example.com' }), () => PS.editEntry(p2, 'education', 'change', 'education:0', { start: 'soon' }), () => PS.editEntry(p2, 'education', 'change', 'education:9', { grade: '9/10' }), () => PS.editEntry(p2, 'education', 'change', 'education:0', { level: 'Wizard' }), () => PS.editEntry(p2, 'projects', 'add', '', { link: 'javascript:alert(1)' })].map(f => { try { f(); return ''; } catch (e) { return e.message; } });
    check('entries: a field that is not the entry\'s, a year that is not one, an unknown id or level, a link that is not http: each refused, saying why', bad.every(Boolean) && /not a field of education/.test(bad[0]), bad.join(' | '));
    const j = PS.editEntry({ experience: ['Software Intern, Northwind (May 2025 – Jul 2025)'], education: [], projects: [] }, 'experience', 'change', 'experience:0', { role: 'Software Engineering Intern', internship: true });
    check('entries: an experience entry changes the same way, its months kept from its dates', j.lines[0] === 'Software Engineering Intern, Northwind (May 2025 – Jul 2025, 3 months)' && j.entry.months === 3, j.lines[0]); }
  // R-4.4-11: what was read, from where; what could not be read
  check('R-4.4-11: the read-back names each value\'s source: the education line used for the graduation year', a.read.find(x => x.k === 'gradYear')?.from.startsWith('from: B.Tech in Information Technology') && a.read.some(x => x.k === 'education' && x.from === 'used for your degree and graduation year') && a.read.find(x => x.k === 'skills')?.from.includes('from your skills list'), JSON.stringify(a.read));
  check('R-4.4-11: an internship and no job: years of work is something to check', a.checks.some(c => c.k === 'yearsExp' && /internship/.test(c.from)), JSON.stringify(a.checks));

  // Part 2: a filled "what fits me" profile by rules (R-4.4-07 to R-4.4-09, R-4.6-07)
  const NOW2 = Date.parse('2026-12-11T12:00:00Z');
  const asha = { headline: a.headline, country: a.country, gradYear: a.gradYear, degree: a.degree, yearsExp: a.yearsExp, skills: names(a), experience: a.experience.map(PS.roleLine), education: a.education.map(PS.eduLine), projects: a.projects.map(PS.projectLine), entries: a.entries };
  const K = PS.kindsOf(asha, NOW2);
  check('R-4.4-07: a Flutter, Kotlin and FastAPI student gets Mobile, Backend and Software Engineering, and nothing from Docker or SQL', ['Mobile', 'Backend', 'Software Engineering'].every(k => K.kinds.includes(k)) && !K.kinds.includes('DevOps / Cloud') && !K.kinds.includes('Full-stack') && K.fields.join() === 'Computing', JSON.stringify(K));
  check('R-4.4-07: each kind carries its evidence in words', /Flutter in Pocket Budget/.test(K.why.Mobile) && /FastAPI in Order API/.test(K.why.Backend) && /Information Technology/.test(K.why['Software Engineering']), JSON.stringify(K.why));
  check('R-4.4-07: Python, SQL, Java, Git, Docker, Linux and Excel point to no kind', PS.kindsOf({ skills: ['Python', 'SQL', 'Java', 'Git', 'Docker', 'Linux', 'Excel'] }).kinds.length === 0);
  check('R-4.4-07: two listed skills point to a kind; one alone does not', PS.kindsOf({ skills: ['HTML', 'CSS'] }).kinds.join() === 'Frontend,Software Engineering' && PS.kindsOf({ skills: ['React'] }).kinds.length === 0, JSON.stringify([PS.kindsOf({ skills: ['HTML', 'CSS'] }).kinds, PS.kindsOf({ skills: ['React'] }).kinds]));
  check('R-4.4-07: Full-stack when Frontend and Backend both show', PS.kindsOf({ skills: ['React', 'Next.js', 'Django', 'Flask'] }).kinds.includes('Full-stack'));
  check('R-4.4-07: business kinds come only from a headline, a title or a degree, never from a listed skill', !PS.kindsOf({ skills: ['Sales', 'Marketing', 'Excel'] }).kinds.length && PS.kindsOf({ headline: 'Sales Executive', skills: ['Python'] }).kinds.join() === 'Sales', JSON.stringify(PS.kindsOf({ headline: 'Sales Executive' })));
  check('R-4.4-07: "Sales Engineer" is pre-sales, not sales; "Technical Product Manager" is not plain product', PS.kindsOf({ headline: 'Sales Engineer' }).kinds.includes('Solutions & Pre-sales') && !PS.kindsOf({ headline: 'Sales Engineer' }).kinds.includes('Sales') && !PS.kindsOf({ headline: 'Technical Product Manager' }).kinds.includes('Product'), JSON.stringify([PS.kindsOf({ headline: 'Sales Engineer' }).kinds, PS.kindsOf({ headline: 'Technical Product Manager' }).kinds]));
  const mech = PS.kindsOf({ skills: ['SolidWorks', 'CAD'], education: ['B.Tech in Mechanical Engineering, Test Institute, 2023–2027'] });
  check('R-4.4-07/08: a mechanical student is Mechanical in Core Engineering, with no Software Engineering', mech.kinds.join() === 'Mechanical' && mech.fields.join() === 'Core Engineering', JSON.stringify(mech));
  const chip = PS.kindsOf({ education: ['B.Tech in Electronics, Test Institute, 2023–2027'], projects: ['UART Core (2025) · Verilog, FPGA'] });
  check('R-4.4-07/08: Verilog in a project gives Chip Design and Embedded; an electronics degree with that work is Core Engineering and Computing', chip.kinds.includes('Chip Design') && chip.kinds.includes('Embedded / Firmware') && chip.fields.includes('Core Engineering') && chip.fields.includes('Computing'), JSON.stringify(chip));
  check('R-4.4-07: Verilog only listed (no project) gives no Chip Design', !PS.kindsOf({ skills: ['Verilog', 'VHDL'] }).kinds.includes('Chip Design'));
  check('R-4.4-07: a club post\'s title gives no kind', !PS.kindsOf({ experience: ['Marketing Lead, Robotics Club (Jan 2024 – Dec 2024)'] }).kinds.length);
  const fit0 = F.rulesFit(asha, NOW2);
  check('R-4.4-08: the rules-built fit profile is filled: kinds, fields, places from the country; nothing about wishes', fit0.roleKinds.includes('Mobile') && fit0.fields.join() === 'Computing' && fit0.places.join() === 'India' && fit0.workModes.length === 0 && fit0.avoidKinds.length === 0 && fit0.level === 'fresher' && /Internships are shown, because you are a student/.test(fit0.summary) && !/ AI /.test(fit0.summary), JSON.stringify(fit0));
  check('R-4.4-08: level is a label: a student with 2 years is junior, never senior while studying; 6 years after study is senior', F.rulesFit({ yearsExp: 2, gradYear: 2027 }, NOW2).level === 'junior' && F.rulesFit({ yearsExp: 8, gradYear: 2027 }, NOW2).level === 'junior' && F.rulesFit({ yearsExp: 6, gradYear: 2018 }, NOW2).level === 'senior');
  check('R-4.4-09: never inferred: work modes, kinds to avoid, citizenship', ['workModes', 'avoidKinds'].every(k => fit0[k].length === 0) && !('citizenship' in fit0));
  // your edits stay yours; a new résumé's kinds are offered, not added
  let fp1 = F.buildFit({ profile: asha, now: NOW2 });
  fp1 = F.editFit(fp1, { set: { roleKinds: ['Mobile'], avoidKinds: ['Backend'] } }).fit;
  const asha2 = { ...asha, skills: [...asha.skills, 'Spark', 'Airflow'] };
  const fp2 = F.buildFit({ profile: asha2, prev: fp1, now: NOW2 });
  check('R-4.4-07: a rebuild keeps the kinds you edited and removed, and offers new ones ("also suggests")', fp2.roleKinds.join() === 'Mobile' && fp2.avoidKinds.join() === 'Backend' && fp2.suggest.includes('Data Engineering') && !fp2.suggest.includes('Backend'), JSON.stringify([fp2.roleKinds, fp2.suggest]));
  const fp3 = F.buildFit({ profile: asha, prev: F.editFit(F.buildFit({ profile: asha, now: NOW2 }), { set: { avoidKinds: ['Mobile'] } }).fit, now: NOW2 });
  check('R-4.4-07: a kind you put in Not for me never comes back among your kinds', !fp3.roleKinds.includes('Mobile') && fp3.roleKinds.includes('Backend'), JSON.stringify(fp3.roleKinds));
  const v3 = { ...F.buildFit({ profile: {}, now: NOW2 }), v: 3 }; delete v3.onlyMine; delete v3.followRoles; v3.yearsAbove = 4; v3.source.yearsAbove = 'you';
  check('R-4.4-08: a fit profile built before this is rebuilt once on load, keeping your values', F.migrateFit(v3, asha) && v3.builtFrom === '' && v3.v === 5 && v3.onlyMine === false && v3.followRoles === 'all' && v3.yearsAbove === 4 && !F.migrateFit(v3, asha) && F.buildFit({ profile: asha, prev: v3, now: NOW2 }).yearsAbove === 4);
  { const mk = you => { const f = { ...F.buildFit({ profile: {}, now: NOW2 }), v: 4 }; f.yearsAbove = 2; f.source.yearsAbove = you ? 'you' : 'default'; return f; }; const dflt = mk(false), mine = mk(true);
    check('years above yours: a profile still on the old default of 2 moves to 0 once on load; a number you set yourself stays', F.migrateFit(dflt, asha) && dflt.yearsAbove === 0 && dflt.v === 5 && F.migrateFit(mine, asha) && mine.yearsAbove === 2 && !F.migrateFit(dflt, asha), JSON.stringify([dflt.yearsAbove, mine.yearsAbove])); }
  // R-4.6-07: kinds order; "Only my kinds" hides other computing kinds; unsure roles are not judged by kind
  const qa = { id: 'q1', title: 'QA Engineer', company: 'X', specialty: 'QA / Testing', cs: true, type: 'Full-time', postedAt: new Date(NOW2 - 864e5).toISOString() };
  const mob = { ...qa, id: 'm1', title: 'Flutter Developer', specialty: 'Mobile' };
  const Pk = fp => O.personOf(asha, fp, NOW2);
  const off = O.outcomeOf(qa, {}, Pk(fp0())), on = O.outcomeOf(qa, {}, Pk({ ...fp0(), onlyMine: true }));
  function fp0() { return F.buildFit({ profile: asha, now: NOW2 }); }
  check('R-4.6-07: "Only my kinds" off (the default): another computing kind is not set aside; on: it is, with the reason', off.rule !== 'mykinds' && on.o === 'aside' && on.rule === 'mykinds' && /you show only your kinds of work/.test(on.why), JSON.stringify([off.o, on.why]));
  check('R-4.6-07: "Only my kinds" never sets aside one of your kinds, or a role not surely computing', O.outcomeOf(mob, {}, Pk({ ...fp0(), onlyMine: true })).rule !== 'mykinds' && O.outcomeOf({ ...qa, cs: null }, {}, Pk({ ...fp0(), onlyMine: true })).rule !== 'mykinds');
  // (the merge with the alerts work) a role "Only my kinds" sets aside never alerts, not even through a view's bell
  const bellScope = [{ id: 'p1', open: true, own: {}, ctx: { tracking: {} }, filterSets: [{ name: 'Everything', alert: true, filters: {} }] }];
  const alertsFor = r => F.decideAlerts({ jobs: [{ ...qa, sources: [], postedAt: qa.postedAt }], scopes: bellScope, outcomeFor: () => r, personFor: () => Pk({ ...fp0(), onlyMine: true }) });
  const offA = alertsFor(off), onA = alertsFor(on);
  check('R-4.6-07: a role set aside by "Only my kinds" sends no alert, Lookout\'s own or a bell\'s; with the switch off the same role does', onA.length === 0 && (off.o === 'aside' || offA.length === 1), JSON.stringify([off.o, offA.length, onA.length]));
  check('R-4.6-07: your kinds come first in the order', O.outcomeOf(mob, {}, Pk(fp0())).mine === true && O.compareKeys(O.orderKey(mob, O.outcomeOf(mob, {}, Pk(fp0())), NOW2), O.orderKey(qa, off, NOW2)) < 0);
}

// One set of entry ids (the merge of the CV work and Reading the person): the structured entries carry the ids a CV
// line names and a role's picks are kept by; older picks named by text are turned into ids.
{
  const PS = await import('../public/person.mjs'); const PK = await import('../src/cvpicks.mjs'); const CV = await import('../src/cv.mjs');
  const pr = { experience: ['Data Intern, Fabrikam (May 2025 – Jul 2025, 3 months)', 'Developer, Contoso (Jan 2023 – Dec 2024)'], education: ['B.Tech, Northwind Institute, 2021–2025'], projects: ['Tidepool (2026) · Go, React; a tide-chart app', 'Campus Market (2026) · FastAPI'] };
  const e0 = PS.entriesFor(pr, null);
  check('entry ids: a new profile\'s entries are numbered by place, as CV lines name them', e0.jobs.map(x => x.id).join() === 'experience:0,experience:1' && e0.projects[1].id === 'projects:1' && e0.education[0].id === 'education:0' && e0.next.projects === 2);
  const legacy = PS.entriesFor(pr, { jobs: e0.jobs.map(({ id, ...x }) => x), projects: [], education: [] });
  check('entry ids: entries saved before they had ids get each line\'s place, keeping the person\'s tick', legacy.jobs[1].id === 'experience:1' && legacy.jobs[1].counted === e0.jobs[1].counted);
  const moved = PS.entriesFor({ ...pr, projects: ['New Thing (2027) · Rust', 'Campus Market (2026) · FastAPI', 'Tidepool (2026) · Go, React; a tide-chart app, now with maps'] }, e0);
  check('entry ids: a new line gets a new id, a moved line keeps its id, a line edited in place keeps the id of the one it replaced', moved.projects.map(x => x.id).join() === 'projects:2,projects:1,projects:0', JSON.stringify(moved.projects.map(x => x.id)));
  const gone = PS.entriesFor({ ...pr, projects: [pr.projects[0], 'Another (2027) · Go'] }, e0);
  check('entry ids: an id is never given to a second entry (the removed project\'s id is not reused)', gone.projects[1].id === 'projects:2' && gone.next.projects === 3, JSON.stringify(gone.projects.map(x => x.id)));
  check('entry ids: a project\'s stack ends at a semicolon', e0.projects[0].stack.join() === 'Go,React');
  const p = { ...pr, entries: e0, cvChooser: 'you', skills: ['Go'] };
  const items = PK.profileItems(p);
  check('picks: the checklist is the structured entries, with their ids and what was read', items.experience[1].id === 'experience:1' && items.experience[1].org === 'Contoso' && items.projects[0].stack === 'Go, React' && items.education[0].school === 'Northwind Institute');
  check('picks: a CV line names the same ids', CV.profileEntries(p).filter(x => x.section === 'projects').map(x => x.id).join() === 'projects:0,projects:1');
  const old = { mode: 'you', off: { projects: ['Campus Market (2026) · FastAPI', 'A project long gone'], experience: [], education: [], skills: ['Go'] } };
  const mig = PK.migratePicks(p, old);
  check('picks: older picks kept by text become entry ids; a text no entry has is dropped; skills stay', mig.off.projects.join() === 'projects:1' && mig.off.skills.join() === 'Go' && mig.mode === 'you', JSON.stringify(mig));
  const p2 = { ...p, projects: ['Fresh (2027) · Rust', 'Tidepool (2026) · Go, React; a tide-chart app', 'Campus Market (2026) · FastAPI, Docker'] }; p2.entries = PS.entriesFor(p2, e0);
  const r = PK.resolvePicks(p2, mig);
  check('picks: a pick stays with its entry when a line is added above it and when its line is edited in place', r.items.projects.map(x => `${x.id}:${x.on}`).join() === 'projects:2:true,projects:0:true,projects:1:false', JSON.stringify(r.items.projects.map(x => [x.id, x.on])));
  check('picks: older picks kept by text still count before they are turned into ids', PK.resolvePicks(p, old).items.projects[1].on === false);
}

// ---------------------------------------------------------------- release 3.0.0: a failed update check, and the Node a printed command uses
{
  const U = await import('../src/updates.mjs'); const { HttpError } = await import('../src/util.mjs'); const C = await import('../src/connect.mjs');
  const path = await import('node:path');
  const why = [new HttpError(404, 'x'), new HttpError(403, 'x'), Object.assign(new Error('GitHub’s hourly limit is used up.'), { rateLimited: true }), Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }), new Error('could not reach GitHub (ECONNREFUSED)'), Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }), new SyntaxError('Unexpected token <'), Object.assign(new Error('no published release found'), { status: 404 })].map(U.whyFailed);
  check('updates: why a check failed is a short phrase for each failure (404 private or moved, 403, hourly limit, no network, refused, timeout, not a Lookout file, no release)', why.join('|') === 'the project’s files were not found on GitHub (404)|GitHub refused the request (403)|GitHub’s hourly limit is used up|no connection to GitHub|no connection to GitHub|GitHub did not answer in time|the file on GitHub is not one Lookout can read|the project’s files were not found on GitHub (404)', why.join(' | '));
  const realFetch = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('Not Found', { status: 404 }); };
  try {
    let e1 = null, e2 = null; try { await U.fetchBoardList(); } catch (e) { e1 = e; } try { await U.fetchVocab(); } catch (e) { e2 = e; }
    check('updates: a private or missing repository (404) makes the board list and vocabulary checks fail with that reason, one request each, no retry', calls === 2 && U.whyFailed(e1) === U.whyFailed(e2) && /404/.test(U.whyFailed(e1)), `${calls} ${e1?.message} ${e2?.message}`);
  } finally { globalThis.fetch = realFetch; }
  const dir = fs.mkdtempSync(path.join((await import('node:os')).tmpdir(), 'lookout-node-'));
  const fakeNode = path.join(dir, process.platform === 'win32' ? 'node.exe' : 'node'); fs.writeFileSync(fakeNode, '');
  const spaced = path.join(dir, 'with space', 'node.exe');
  check('connect command: the Node a terminal finds by itself is written as plain "node"', C.nodeCommand(fakeNode, process.platform, dir) === 'node');
  check('connect command: another Node (the download\'s runtime) is written as its full path; quoted with "& " on Windows when it has a space (PowerShell), quoted elsewhere', C.nodeCommand('C:\\Lookout\\runtime\\node.exe', 'win32', '') === 'C:\\Lookout\\runtime\\node.exe' && C.nodeCommand(spaced, 'win32', '') === `& "${spaced}"` && C.nodeCommand('/opt/my apps/node', 'linux', '') === '"/opt/my apps/node"');
  check('connect command: the whole command runs bin/lookout.mjs with that Node', C.lookoutCommand('C:\\L', 'connect --print', 'C:\\L\\runtime\\node.exe', 'win32') === `C:\\L\\runtime\\node.exe "${path.join('C:\\L', 'bin', 'lookout.mjs')}" connect --print`);
  fs.rmSync(dir, { recursive: true, force: true });
}

// 10. The careers sites of Google, Microsoft, Amazon and Apple (src/careers.mjs), on made-up pages shaped like theirs; no
// request leaves the computer.
{
  const C = await import('../src/careers.mjs'); const { canonicalUrl } = await import('../src/util.mjs'); const { JOB_SOURCES } = await import('../src/sources.mjs');
  const { TextReader, textRoute, SLOW_HOSTS, getPostingJson } = await import('../src/fulltext.mjs');
  const T0 = Date.parse('2026-12-20T06:17:23Z'), MIN = 60e3, H = 36e5, D = 864e5; const sec = ms => Math.floor(ms / 1000);
  const real = globalThis.fetch; let asked = [], answer = () => new Response('', { status: 500 });
  globalThis.fetch = async (url, o = {}) => { const u = String(url); asked.push({ u, ua: new Headers(o.headers).get('user-agent') || '' }); return answer(u); };
  const ok = body => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 200 });
  const no = (status, body = 'Please try again later') => new Response(body, { status });
  const fails = async p => { try { await p; return ''; } catch (e) { return String(e.message || e); } };

  // ---- Google: one role, one page of the search, one role's own page
  const gRow = (id, title, { places = ['Bengaluru, Karnataka, India'], at = T0, later = [], level = 2, remote = 0 } = {}) => {
    const x = Array(21).fill(null); x[0] = id; x[1] = title; x[3] = [null, '<ul><li>Write and test code.</li></ul>']; x[4] = [null, '<h3>Minimum qualifications:</h3><ul><li>Python</li></ul>']; x[7] = 'Google';
    x[9] = places.map(p => [p]); x[10] = [null, '<p>You will build tools other teams use.</p>']; x[12] = at ? [sec(later[0] || at), 0] : null; x[13] = at ? [sec(at), 0] : null; x[14] = at ? [sec(later[1] || at), 0] : null; x[16] = remote; x[20] = level; return x; };
  const data = (key, d) => `<script>AF_initDataCallback({key: '${key}', hash: '1', data:${JSON.stringify(d)}, sideChannel: {}});</script>`;
  const gList = (rows, total = rows.length) => `<html><body>${data('ds:1', [rows.length ? rows : null, null, total, 20])}</body></html>`;
  const gRole = id => `<html><body>${data('ds:0', [gRow(id, 'A role')])}${data('ds:1', [[gRow('700000099', 'Another')], null, 1, 20])}</body></html>`;
  const gGone = `<html><body>${data('ds:0', [])}${data('ds:1', [[gRow('700000099', 'Another')], null, 1, 20])}</body></html>`;
  const p1 = C.googlePosting(gRow('700000001', 'Software Engineering Intern, Summer 2027', { places: ['Bengaluru, Karnataka, India', 'Hyderabad, Telangana, India'], later: [T0 + 9 * D, T0 + 3 * D], level: 5 }));
  check('careers sites, Google: a role gives its number, places, level, kind, full text in parts and the link to its own page', p1.sourceJobId === 'google:700000001' && p1.company === 'Google' && p1.url === 'https://www.google.com/about/careers/applications/jobs/results/700000001' && p1.location === 'Bengaluru, Karnataka, India; Hyderabad, Telangana, India' && p1.typeHint === 'Internship' && p1.levelHint === 'Intern' && p1.remote === undefined
    && /^About the job\n[\s\S]*other teams use[\s\S]*Responsibilities\n[\s\S]*test code[\s\S]*Minimum qualifications:[\s\S]*Python/.test(p1.description), JSON.stringify(p1));
  check('careers sites, Google: the posted date is the earliest of its three times (the others move when Google refreshes a role)', p1.postedAt === new Date(sec(T0) * 1000).toISOString() && p1.precision === 'minute');
  { const says = (list, text, remote = 1) => { const x = gRow('700000009', 'Engineer', { places: list, remote }); x[9] = list.map(p => [p, [p], null, null, null, /, CA$/.test(p) ? 'CA' : p === 'Poland' ? 'PL' : 'US']); x[18] = [null, text]; return C.googlePosting(x).location; };
    const both = says(['Austin, TX, USA', 'Arizona, USA', 'Poland'], 'Note: you can share your preferred location:<br><br><b>In-office locations: Austin, TX, USA.</b><br><b>Remote location(s): Arizona, USA; Poland.</b>'), same = says(['Singapore', 'Singapore'], '<b>In-office locations: Singapore.</b><br><b>Remote location(s): Singapore.</b>');
    check('careers sites, Google: a role done from home is stored with the places it may be done from, as its text states them; its offices stay offices', both === 'Austin, TX, USA; Remote, Arizona, USA; Remote, Poland' && same === 'Singapore; Remote, Singapore' && says(['Minnesota, USA'], '<b>Remote location: Minnesota, USA.</b>') === 'Remote, Minnesota, USA' && says(['Brazil'], '') === 'Remote, Brazil' && says(['Austin, TX, USA'], '<b>In-office locations: Austin, TX, USA.</b>', 0) === 'Austin, TX, USA', JSON.stringify([both, same]));
    check('careers sites, Google: a place that ends with a country\'s two letters is written out, so Quebec is not read as California', says(['Quebec, CA'], '<b>Remote location: Quebec, CA.</b>') === 'Remote, Quebec, Canada'); }
  const p2 = C.googlePosting(gRow('700000002', 'Data Engineer', { at: 0, remote: 1, level: 0 }));
  check('careers sites, Google: no time means no date, never a guess; no level means none; "remote" only where Google marks it', p2.postedAt === null && p2.precision === 'unknown' && p2.levelHint === '' && p2.typeHint === '' && p2.remote === true && C.googlePosting(gRow('', 'x')) === null && C.googlePosting(gRow('700000003', ' ')) === null, JSON.stringify(p2));
  check('careers sites, Google: a search with no results is no fault; a page of another shape is refused in words', C.parseGoogleList(gList([], 0)).jobs.length === 0 && /does not understand; nothing was changed/.test(await fails((async () => C.parseGoogleList('<html>new design</html>'))())) && /does not understand/.test(await fails((async () => C.parseGoogleList(gList([['x'], ['y']])))())));
  check('careers sites, Google: a role\'s own page says open, taken down, or cannot tell (another role, or a changed page)', C.googleOpen(gRole('700000001'), '700000001') === true && C.googleOpen(gGone, '700000001') === false && C.googleOpen(gRole('700000002'), '700000001') === null && C.googleOpen('<html>new design</html>', '700000001') === null && C.googleOpen(`${data('ds:0', [])}`, '700000001') === null);

  // ---- links: the number names the role
  const gLong = 'https://www.google.com/about/careers/applications/jobs/results/700000001-software-engineering-intern-summer-2027?location=India&sort_by=date', gOld = 'https://careers.google.com/jobs/results/700000001-software-engineering-intern/?src=Online';
  const mLong = 'https://apply.careers.microsoft.com/careers/job/1970393550000001?domain=microsoft.com&hl=en', mShort = 'https://apply.careers.microsoft.com/careers/job/1970393550000001';
  check('careers sites: a link with the role\'s words or a search after its number is the same link; another number, and Google\'s other pages, are not', canonicalUrl(gLong) === canonicalUrl(p1.url) && canonicalUrl(gOld) === canonicalUrl(p1.url) && canonicalUrl(mLong) === canonicalUrl(mShort) && canonicalUrl(p1.url) !== canonicalUrl(p2.url) && canonicalUrl(mShort) !== canonicalUrl(mShort.slice(0, -1) + '2')
    && canonicalUrl('https://www.google.com/about/careers/applications/jobs/results?location=India') === 'google.com/about/careers/applications/jobs/results?location=india' && C.googleId(gLong) === '700000001' && C.googleId(gOld) === '700000001' && C.microsoftId(mLong) === '1970393550000001' && C.googleId(mLong) === null && C.microsoftId('https://careers.example/careers/job/1970393550000001') === null);

  { const { websiteFor } = await import('../src/contacts.mjs'); const site = (url, c) => websiteFor({ company: 'x', url, applyUrl: url }, c);
    check('careers sites: none is taken for the company\'s website, where the contact finder would look for its contact and team pages', [p1.url, mShort, 'https://www.amazon.jobs/en/jobs/10600001/x', 'https://atoz.amazon/en-us/jobs/job/10600001', 'https://jobs.apple.com/en-in/details/200600001/x'].every(u => site(u) === '' && site(u, { website: new URL(u).origin }) === '') && site('https://acme.example/jobs/1') === 'https://acme.example' && site(mShort, { website: 'https://www.microsoft.com' }) === 'https://www.microsoft.com'); }
  { const { dir: kdir } = await makeData(); const st = new Store(kdir); await st.load(); const old = 'google.com/about/careers/applications/jobs/results/700000701-software-engineer?location=india', set = 'apply.careers.microsoft.com/careers/job/1970393550000702?hl=en';
    st.gone.add(old); st.offScope.add(set, 'Staff Nurse', 'Microsoft'); st.dirty = true; await st.save(); st.db?.close(); const back = new Store(kdir); await back.load(); const at = new Date().toISOString();
    const a = back.ingest({ source: 'gh:somebody/list', title: 'Software Engineer', company: 'Google', url: C.googleUrl('700000701'), location: 'Bengaluru, India', description: '', postedAt: at, precision: 'minute' });
    check('careers sites: a role removed or set aside before links were read by their number stays out after the update', !a.job && !a.isNew && back.gone.has(canonicalUrl(C.googleUrl('700000701'))) && !back.gone.has(old) && back.offScope.has(canonicalUrl(C.microsoftUrl('1970393550000702'))) && back.offScope.size === 1, JSON.stringify([a, [...back.gone].filter(x => /google/.test(x)), [...back.offScope]]));
    back.db?.close(); fs.rmSync(kdir, { recursive: true, force: true }); }

  // ---- Google, pass by pass
  const rowsFrom = (from, n, o) => Array.from({ length: n }, (_, i) => gRow(String(from + i), `Software Engineer ${from + i}`, o));
  let now = T0, places = ['India']; const G = (cursor, more = {}) => C.googleCareers({ cursor, places, pause: 0, now: () => now, ...more }); const says = (id, cursor) => C.careersNote(id, cursor, places);
  let india = rowsFrom(700000100, 20), pages = {};
  answer = u => { const id = C.googleId(u); if (id) return pages[id] ?? no(404); if (/target_level=INTERN/.test(u)) return ok(gList([gRow('700000001', 'Software Engineering Intern', { level: 5 })])); if (/target_level=EARLY/.test(u)) return ok(gList(rowsFrom(700000300, 20, { level: 1 }), 27)); if (/has_remote/.test(u)) return ok(gList(rowsFrom(700000400, 3, { places: ['Remote, USA'], remote: 1 }))); return ok(gList(india, 230)); };
  const g = {}; let r = await G(g);
  check('careers sites, Google: the first pass asks its four searches once each, never a further page, under Lookout\'s own name', asked.length === 4 && asked.every(x => x.u.startsWith('https://www.google.com/about/careers/applications/jobs/results?') && !/[?&]page=/.test(x.u) && /^Lookout\//.test(x.ua)) && r.length === 44 && r.openIds.length === 44 && !r.goneIds.length && !r.rest && !r.problem, JSON.stringify([asked.map(x => x.u), r.length]));
  check('careers sites, Google: the Sources page is told how much each search showed of how much there is, and why', says('google-careers', g) === 'Google’s rules for automated readers do not allow turning the pages of its job search, so each search gives its newest 20 roles only: India 20 of 230 (internships 1 of 1, early career 20 of 27), remote anywhere 3 of 3.', says('google-careers', g));
  asked = []; now += 30 * MIN; india = [gRow('700000200', 'New role'), ...india.slice(0, 19)]; r = await G(g);
  check('careers sites, Google: the next pass asks one search, and the new role is in it', asked.length === 1 && r.length === 20 && r.some(j => j.title === 'New role') && !/missed/.test(says('google-careers', g)));
  asked = []; now += 30 * MIN; india = rowsFrom(700000500, 20); r = await G(g);
  check('careers sites, Google: more than 20 new roles since the last read: the other searches of that country are read at once, and the Sources page says some were missed', asked.length === 3 && /On \d+ \w+ more than 20 had gone up in India since the read before, so some were missed\./.test(says('google-careers', { ...g, lists: { ...g.lists, India: { ...g.lists.India, missedAt: Date.now() } } })), says('google-careers', g));
  asked = []; now += 30 * MIN; pages = { 700000111: ok(gRole('700000111')), 700000112: ok(gGone), 700000113: ok('<html>new design</html>') };
  r = await G(g, { due: () => ['700000111', '700000112', '700000113', '700000114', '700000500'] });
  check('careers sites, Google: roles no search shows any more are looked at one by one: open, taken down (its page is gone, or answers 404), or left alone when the page cannot be read; one the search still shows is not asked', asked.length === 5 && r.openIds.includes('700000111') && r.goneIds.join() === '700000112,700000114' && !r.openIds.includes('700000113'), JSON.stringify([asked.length, r.goneIds]));

  // ---- a refusal, a bot check, a changed page, no answer
  const good = answer; asked = []; now += 30 * MIN; answer = () => no(429); r = await G(g);
  check('careers sites, a refusal: nothing is taken, nothing is closed, and the site is left alone for six hours, said in words', r.length === 0 && !r.goneIds.length && r.rest === now + 6 * H && /^Google asked Lookout to slow down, so Lookout leaves it alone until \d\d:\d\d\.$/.test(r.restWhy) && asked.length === 1, r.restWhy);
  asked = []; now += 3 * H; r = await G(g); const during = asked.length; now += 3 * H + 1; r = await G(g);
  check('careers sites, a refusal: while the site rests it is not asked; refused again, the rest doubles, up to a day', during === 0 && asked.length === 1 && r.rest === now + 12 * H && (now = r.rest + 1) && (r = await G(g)).rest === now + 24 * H && (now = r.rest + 1) && (r = await G(g)).rest === now + 24 * H);
  now = r.rest + 1; answer = () => ok('<html><title>Sorry...</title>Our systems have detected unusual traffic from your computer network. <div id="recaptcha"></div></html>'); r = await G(g);
  check('careers sites, a bot check served as an ordinary page is a refusal: the site is left alone and the words say so', r.length === 0 && r.rest > now && /^Google asked for a browser check, so Lookout leaves it alone/.test(r.restWhy), r.restWhy);
  now = r.rest + 1; answer = good; r = await G(g); check('careers sites: once it answers again, the reads go on and the count of refusals starts over', r.length >= 20 && !r.rest && g.refusals === 0);
  answer = () => ok('<html>new design</html>'); const changed = await fails(G(g)); answer = () => { throw new TypeError('fetch failed'); }; const down = await fails(G(g)); answer = () => { throw new DOMException('timed out', 'TimeoutError'); }; const late = await fails(G(g));
  check('careers sites: a changed page and a dead line are errors, not empty lists', /does not understand; nothing was changed/.test(changed) && down === 'the site did not answer' && late === down, `${changed} | ${down} | ${late}`);
  answer = u => (/target_level=EARLY/.test(u) ? ok('<html>new design</html>') : good(u)); r = await G({});
  { const gf = {}; r = await G(gf); check('careers sites: when a later search fails, the others are read all the same, and the row and the log say which one did not work', r.length === 24 && !r.problem && !r.rest && /^India:early: Google sent a page Lookout does not understand/.test(r.failed.join()) && /The last read of early career in India did not work \(Google sent a page Lookout does not understand; nothing was changed\); it is asked for again at its next turn\./.test(says('google-careers', gf)), `${r.length} · ${r.failed} · ${says('google-careers', gf)}`); }

  // ---- Microsoft: one role
  const farRead = () => ({ remote: { at: T0 + 999 * D, fullAt: T0 + 999 * D, count: 0 } }); // (the remote list as read already; it has its own checks below)
  const mRow = (id, name, { places = ['India, Telangana, Hyderabad'], at = T0 } = {}) => ({ id, displayJobId: `2000${id % 1000}`, name, locations: places, postedTs: at ? sec(at) : null, workLocationOption: 'onsite' });
  const mList = (rows, count) => ok({ status: 200, data: { positions: rows, count } });
  const mText = (id, more = {}) => ok({ status: 200, data: { id, name: 'x', locations: ['India, Telangana, Hyderabad'], jobDescription: `<b>Overview</b><br><p>You will build cloud services with a team. ${'Every week brings something new to learn. '.repeat(8)}</p>`, efcustomTextEmploymentType: ['Full-Time'], efcustomTextWorkSite: ['Fully on-site'], ...more } });
  const M0 = 1970393550000000; const m1 = C.microsoftPosting(mRow(M0 + 1, 'Software Engineer', { places: ['India, Telangana, Hyderabad', 'India, Multiple Locations, Multiple Locations'] }));
  check('careers sites, Microsoft: a role gives its number, its link and its places the way every other source writes them', m1.sourceJobId === `microsoft:${M0 + 1}` && m1.url === mShort && m1.location === 'Hyderabad, Telangana, India; India (multiple locations)' && m1.company === 'Microsoft' && m1.precision === 'minute' && m1.description === '' && C.microsoftPosting({ name: 'x' }) === null && C.microsoftPosting(mRow(M0, '')) === null, JSON.stringify(m1));
  const mid = C.microsoftPosted(Date.parse('2026-12-17T18:30:00Z') / 1000);
  const day = t => { const x = C.microsoftPosted(Date.parse(t) / 1000); return x.precision === 'date' ? x.postedAt.slice(0, 10) : x.precision; };
  check('careers sites, Microsoft: a time that is midnight somewhere is that day, wherever it is: India, Redmond in winter and summer, Berlin, London, Tokyo, Auckland, Honolulu; a minute earlier or later is a time', day('2026-11-13T08:00:00Z') === '2026-11-13' && day('2026-07-13T07:00:00Z') === '2026-07-13' && day('2026-12-17T23:00:00Z') === '2026-12-18' && day('2026-12-18T00:00:00Z') === '2026-12-18' && day('2026-12-17T15:00:00Z') === '2026-12-18' && day('2026-12-17T11:00:00Z') === '2026-12-18' && day('2026-12-17T10:00:00Z') === '2026-12-17' && day('2026-12-17T18:31:00Z') === 'minute' && day('2026-12-17T07:59:00Z') === 'minute');
  check('careers sites, Microsoft: a time of midnight in India is a day, not a minute; no time is no date', mid.precision === 'date' && mid.postedAt === '2026-12-18T00:00:00.000Z' && C.microsoftPosted(null).postedAt === null && C.microsoftPosted(null).precision === 'unknown', JSON.stringify(mid));
  const dt = C.microsoftDetail({ data: { jobDescription: '<p>Build.</p>', efcustomTextWorkSite: ['0 days / week in-office – remote'], efcustomTextEmploymentType: ['Internship'], locations: ['India, Karnataka, Bangalore'] } });
  check('careers sites, Microsoft: the role\'s own answer adds the text, the work site in Microsoft\'s words, and "remote" only where it says so', dt.text === 'Build.\n\nWork site: 0 days / week in-office – remote' && dt.remote === true && dt.typeHint === 'Internship' && dt.location === 'Remote, Bangalore, Karnataka, India' && C.microsoftDetail({ data: { jobDescription: 'x', efcustomTextWorkSite: ['Fully on-site'] } }).remote === undefined && C.microsoftDetail(null).text === '', JSON.stringify(dt));

  // ---- Microsoft, pass by pass: a list of 34 roles, 10 a page
  let all = Array.from({ length: 34 }, (_, i) => mRow(M0 + 100 - i, i === 1 ? 'Staff Nurse' : `Software Engineer ${i}`, { at: T0 - i * H })); now = T0 + H; let onM = {};
  answer = u => { const q = new URL(u).searchParams; const id = q.get('position_id'); if (id) return onM[id] ? onM[id]() : mText(Number(id)); const s = Number(q.get('start')); return mList(all.slice(s, s + 10), all.length); };
  const m = { lists: farRead() }, host = {}, seenM = new Set(); const starts = () => asked.filter(x => /pcsx\/search/.test(x.u)).map(x => new URL(x.u).searchParams.get('start')).join();
  const MS = async (more = {}) => { asked = []; const out = await C.microsoftCareers({ cursor: m, places, host, pause: 0, again: 0, now: () => now, wants: t => !/nurse/i.test(t), known: u => seenM.has(u), ...more }); for (const p of out) seenM.add(p.url); now += 10 * MIN; return out; };
  r = await MS();
  check('careers sites, Microsoft: a pass asks for one page of 10 and the text of one new role, no more; the others wait for the background reader', asked.length === 2 && starts() === '0' && r.length === 10 && r[0].description.includes('cloud services') && /Work site: Fully on-site$/.test(r[0].description) && r[0].typeHint === 'Full-Time' && r.slice(1).every(j => !j.description) && asked.every(x => /^Lookout\//.test(x.ua)), JSON.stringify(asked.map(x => x.u)));
  check('careers sites, Microsoft: the Sources page is told how far the first read has come', says('microsoft-careers', m) === 'Microsoft limits how fast its lists may be read, so Lookout reads one page of 10 at a time. Still being read, newest first: India (about 10 of 34 roles). Microsoft lists no remote roles now.', says('microsoft-careers', m));
  const walked = []; for (let i = 0; i < 4; i++) { r = await MS(); walked.push(starts()); }
  check('careers sites, Microsoft: the next passes go down the list, two roles early each time so none slips between pages, and every fourth looks at the newest again', walked.join('|') === '8|16|24|0' && seenM.size === 34 && m.lists.India.walk === null, `${walked.join('|')} · ${seenM.size}`);
  check('careers sites, Microsoft: when the whole list is read the words change', says('microsoft-careers', m) === 'Microsoft limits how fast its lists may be read, so Lookout reads one page of 10 at a time. Read whole back to 60 days ago: India (34 roles, 20 Dec). Microsoft lists no remote roles now.', says('microsoft-careers', m));
  r = await MS(); const quiet = starts(); all = [mRow(M0 + 201, 'Staff Nurse', { at: now }), ...all]; r = await MS();
  check('careers sites, Microsoft: with the list read, a pass is one request; a new role left out by its title has no text asked for', quiet === '0' && asked.length === 1 && r[0].title === 'Staff Nurse');
  all = [...Array.from({ length: 25 }, (_, i) => mRow(M0 + 330 - i, `Data Engineer ${i}`, { at: now })), ...all]; await MS(); const short = [starts()]; while (m.lists.India.walk && short.length < 9) { await MS(); short.push(starts()); }
  check('careers sites, Microsoft: a page of only new roles is followed down until known ones come', short.filter(s => s !== '0').join() === '8,16' && all.every(p => seenM.has(C.microsoftUrl(p.id))), short.join('|'));
  now += D; await MS(); const daily = [starts()]; while (m.lists.India.walk && daily.length < 20) { await MS(); daily.push(starts()); }
  check('careers sites, Microsoft: once a day the whole list is read again', daily.filter(s => s !== '0').join() === '8,16,24,32,40,48,56', daily.join('|'));
  all = [...all.slice(0, 20), ...all.slice(20).map(p => ({ ...p, postedTs: sec(now - 61 * D) }))]; now += D; await MS(); const kept = [starts()]; while (m.lists.India.walk && kept.length < 20) { await MS(); kept.push(starts()); }
  check('careers sites, Microsoft: the read stops at a page of roles older than the 60 days Lookout keeps', kept.filter(s => s !== '0').join() === '8,16,24', kept.join('|'));

  onM = { [M0 + 401]: () => no(404, '{"message":"Position not found"}'), [M0 + 402]: () => no(404), [M0 + 403]: () => mText(M0 + 403) }; all = [mRow(M0 + 401, 'Gone at once', { at: now }), ...all]; r = await MS({ due: () => [String(M0 + 402)] }); const g1 = r.goneIds.join(); const dropped = !r.some(j => j.title === 'Gone at once') && !r.openIds.includes(String(M0 + 401));
  r = await MS({ due: () => [String(M0 + 403)] });
  check('careers sites, Microsoft: a role gone before its text is read is dropped; one its list no longer shows is asked for by number: 404 is taken down, an answer is open', dropped && g1 === String(M0 + 402) && r.openIds.includes(String(M0 + 403)) && !r.goneIds.length, g1);
  onM = { [M0 + 501]: () => no(429) }; all = [mRow(M0 + 501, 'Platform Engineer', { at: now }), ...all]; r = await MS();
  check('careers sites, Microsoft: refused in the middle of a pass, it keeps the roles already listed and leaves the site alone; the background reader of texts rests with it', r.some(j => j.title === 'Platform Engineer') && r.rest === now && host.restUntil === r.rest && /^Microsoft asked Lookout to slow down/.test(r.restWhy), r.restWhy);
  now -= 5 * MIN; r = await MS(); const still = asked.length; now += H; host.restUntil = now + H; r = await MS();
  check('careers sites, Microsoft: nothing is asked while it rests, whether this reader or the background one was refused', still === 0 && asked.length === 0 && r.idle === true && r.rest === host.restUntil && /when asked for a role’s text/.test(r.restWhy), r.restWhy);
  { const usual = answer; let no1 = 1; answer = u => (/pcsx\/search/.test(u) && no1-- > 0 ? no(429) : usual(u)); asked = []; const x = await C.microsoftCareers({ cursor: {}, places, pause: 0, again: 0, wants: () => false, now: () => now }); const first = asked.map(a => a.u); no1 = 9; asked = []; const y = await C.microsoftCareers({ cursor: {}, pause: 0, again: 0, now: () => now }); answer = usual;
    check('careers sites, Microsoft: a refused page is asked for once more, and once only; answered then, the pass goes on; refused again, the site rests', first.length === 2 && first[0] === first[1] && x.length === 10 && !x.rest && asked.length === 2 && y.length === 0 && y.rest === now + 10 * MIN, JSON.stringify([first.length, x.length, asked.length, y.rest - now])); }
  { const c = {}, waits = []; answer = () => no(429); for (let i = 0; i < 12; i++) { const x = await C.microsoftCareers({ cursor: c, pause: 0, again: 0, now: () => now }); waits.push((x.rest - now) / MIN); now = x.rest + 1; }
    check('careers sites, Microsoft: it refuses often, so three refusals in a row rest it ten minutes each; from the fourth the rest doubles, up to six hours', waits.join() === '10,10,10,20,40,80,160,320,360,360,360,360', waits.join()); }
  now += 2 * H; answer = () => ok('<html><title>Just a moment...</title></html>'); r = await MS(); const bot = r.restWhy; now += 7 * H; answer = () => ok({ status: 200, data: { roles: [] } }); const other = await fails(MS());
  check('careers sites, Microsoft: a bot check rests the site; an answer of another shape is an error', /browser check/.test(bot) && /does not understand; nothing was changed/.test(other), `${bot} | ${other}`);

  // ---- Amazon: one role, its links
  const aPlace = (city, state, type = 'ONSITE', code = 'IND') => JSON.stringify({ city, normalizedCityName: city, normalizedStateName: state, normalizedCountryName: { IND: 'India', DEU: 'Germany', USA: 'United States', KEN: 'Kenya', NPL: 'Nepal' }[code], normalizedCountryCode: code, type });
  const aRow = (id, title, { places = [aPlace('Bengaluru', 'Karnataka')], date = 'December 20, 2026', kind = 'full-time' } = {}) => ({ id_icims: String(id), title, company_name: 'ADCI - Karnataka', description: 'You will build tools other teams use.<br/><br/>Every week brings something new.', basic_qualifications: '- Knowledge of Python<br/>- Knowledge of algorithms', preferred_qualifications: '- Cloud experience', locations: places, normalized_location: 'Bengaluru, Karnataka, IND', posted_date: date, updated_time: '2 days', job_schedule_type: kind, is_intern: null, job_path: `/en/jobs/${id}/x` });
  const a1 = C.amazonPosting(aRow(10600001, 'SDE I Intern', { places: [aPlace('Bengaluru', 'Karnataka'), aPlace('New Delhi', 'Delhi'), aPlace('Bengaluru', 'Karnataka')], date: 'December  3, 2026' }));
  check('careers sites, Amazon: a role gives its number, every place once, its text in parts, and the page Amazon sends people to', a1.sourceJobId === 'amazon:10600001' && a1.company === 'Amazon' && a1.url === 'https://atoz.amazon/en-us/jobs/job/10600001' && a1.location === 'Bengaluru, Karnataka, India; New Delhi, Delhi, India' && a1.remote === undefined
    && /^You will build tools other teams use\.[\s\S]*Basic qualifications\n- Knowledge of Python\n- Knowledge of algorithms\n\nPreferred qualifications\n- Cloud experience$/.test(a1.description), JSON.stringify(a1));
  check('careers sites, Amazon: the posted date is a day, that same day on any computer; none stated is none, never a guess', a1.postedAt === '2026-12-03T00:00:00.000Z' && a1.precision === 'date' && C.amazonPosting(aRow(10600002, 'x', { date: '' })).postedAt === null && C.amazonPosting(aRow(10600002, 'x', { date: null })).precision === 'unknown' && C.amazonPosting(aRow('', 'x')) === null && C.amazonPosting(aRow(10600002, ' ')) === null, `${a1.postedAt} ${a1.precision}`);
  { const v = pl => { const j = C.amazonPosting(aRow(10600003, 'x', { places: pl })); return `${j.remote}|${j.location}`; };
  check('careers sites, Amazon: a place Amazon marks as virtual is a remote one, the role\'s other places are not', v([aPlace('Hyderabad', 'Telangana', 'VIRTUAL')]) === 'true|Remote, Hyderabad, Telangana, India' && v([aPlace('Hyderabad', 'Telangana', 'VIRTUAL'), aPlace('Pune', 'Maharashtra')]) === 'true|Remote, Hyderabad, Telangana, India; Pune, Maharashtra, India' && v([JSON.stringify({ city: 'Virtual Location - Texas', normalizedStateName: 'Texas', normalizedCountryName: 'United States', type: 'VIRTUAL' })]) === 'true|Remote, Texas, United States' && v([aPlace('Pune', 'Maharashtra')]) === 'undefined|Pune, Maharashtra, India'); }
  check('careers sites, Amazon: a place that cannot be read falls back to the one in words', C.amazonPosting(aRow(10600003, 'x', { places: ['not json'] })).location === 'Bengaluru, Karnataka, IND');
  check('careers sites, Amazon: the old address, the new one, and either in another language are one link; another number is not', ['https://www.amazon.jobs/en/jobs/10600001/sde-i-intern', 'https://amazon.jobs/jobs/10600001', 'https://www.amazon.jobs/en-gb/jobs/10600001/x?cmpid=1', 'https://atoz.amazon/de-de/jobs/job/10600001#origurl=x'].every(u => canonicalUrl(u) === canonicalUrl(a1.url) && C.amazonId(u) === '10600001') && canonicalUrl('https://www.amazon.jobs/en/jobs/10600002/x') !== canonicalUrl(a1.url) && C.amazonId('https://www.amazon.jobs/en/search?x=10600001') === null && C.amazonId(p1.url) === null);

  // ---- Amazon, pass by pass: a list of 520 roles, 100 a page
  let allA = Array.from({ length: 520 }, (_, i) => aRow(10700000 + i, `Software Development Engineer ${i}`)); now = T0; const az = { lists: farRead() }; let odd = null;
  answer = u => { const q = new URL(u).searchParams; const ids = q.getAll('job_id_icims[]'); if (odd) return odd(u); const rows = ids.length ? allA.filter(j => ids.includes(j.id_icims)) : allA; const s = Number(q.get('offset') || 0); return ok({ error: null, hits: rows.length, jobs: rows.slice(s, s + Number(q.get('result_limit'))) }); };
  const AZ = async (more = {}) => { asked = []; const out = await C.amazonCareers({ cursor: az, places, pause: 0, now: () => now, ...more }); now += 30 * MIN; return out; }; const offs = () => asked.map(x => new URL(x.u).searchParams.get('offset') ?? 'ids').join();
  r = await AZ();
  check('careers sites, Amazon: a pass asks for the first page and, on the first read, four more, each five roles early, under Lookout\'s own name', offs() === '0,95,190,285,380' && r.length === 480 && asked.every(x => x.u.startsWith('https://www.amazon.jobs/en/search.json?normalized_country_code[]=IND&') && /^Lookout\//.test(x.ua)) && says('amazon-careers', az).startsWith('Still being read, newest first: India (about 480 of 520 roles).'), `${offs()} · ${r.length} · ${says('amazon-careers', az)}`);
  r = await AZ(); const second = offs(), whole = says('amazon-careers', az); r = await AZ();
  check('careers sites, Amazon: the next pass reaches the end of the list; after that a pass is one request until the next day', second === '0,475' && whole.startsWith('Read whole: India (520 roles, 20 Dec).') && offs() === '0' && az.lists.India.walk === null, `${second} · ${whole} · ${offs()}`);
  now += D; r = await AZ(); check('careers sites, Amazon: once a day the whole list is read again', offs() === '0,95,190,285,380'); await AZ();
  allA = allA.filter(j => !['10700300', '10700301'].includes(j.id_icims)); r = await AZ({ due: () => ['10700300', '10700301', '10700400', '10700005'] });
  check('careers sites, Amazon: roles its list no longer shows are asked after by number in one request, with one known to be open: what is missing was taken down', offs() === '0,ids' && r.goneIds.join() === '10700300,10700301' && r.openIds.includes('10700400') && !/10700005/.test(asked[1].u) && /10700000/.test(asked[1].u), JSON.stringify([offs(), r.goneIds]));
  const page0 = u => ok({ error: null, hits: 90, jobs: /job_id_icims/.test(u) ? [] : allA.slice(0, 90) }), others = u => ok({ error: null, hits: 90, jobs: allA.slice(0, 90) }); odd = page0; const e1 = (await AZ({ due: () => ['10700400'] })).goneIds.length; odd = others; const e2 = (await AZ({ due: () => ['10700400'] })).goneIds.length; odd = null;
  check('careers sites, Amazon: an answer without the role known to be open, or with roles nobody asked for, closes nothing', e1 === 0 && e2 === 0);
  odd = () => no(403); r = await AZ(); const r403 = r.rest - (now - 30 * MIN); r = await AZ(); const quietA = asked.length; now += 7 * H; odd = () => ok('<!doctype html><title>Amazon A to Z</title>'); r = await AZ(); const movedA = r.restWhy; now = r.rest + 1; odd = () => no(404); r = await AZ(); now = r.rest + 1;
  check('careers sites, Amazon: refused, it is left alone for six hours; so it is when the list is no longer at its address, said in words', r403 === 6 * H && quietA === 0 && /^Amazon no longer gives its list at the address Lookout reads, so Lookout leaves it alone until \d\d:\d\d\.$/.test(movedA) && r.restWhy.startsWith('Amazon no longer gives'), `${r403 / H} · ${movedA}`);
  odd = () => ok({ error: null, hits: 5, jobs: [{ name: 'x' }] }); const oddA = await fails(AZ()); odd = () => ok({ error: 'too many', jobs: [], hits: 0 }); const oddB = await fails(AZ()); odd = null;
  check('careers sites, Amazon: an answer of another shape is an error, not an empty list', /does not understand; nothing was changed/.test(oddA) && /does not understand/.test(oddB));
  // ---- Apple: one role of its list, its own page, its links
  const pageOf = data => `<!doctype html><html><head><title>Careers at Apple</title></head><body><div id="root"></div><script>window.__staticRouterHydrationData = JSON.parse(${JSON.stringify(JSON.stringify({ loaderData: { root: {}, ...data }, actionData: null, errors: null }))});</script></body></html>`;
  const pPlace = (name, country = 'India') => ({ postLocationId: 'postLocation-XX', city: '', stateProvince: '', countryName: country, name });
  const pRow = (id, title, { places = [pPlace('Hyderabad')], at = T0, managed = false, home = false } = {}) => ({ id: managed ? `PIPE-${id}` : `${id}-1052`, positionId: String(id), reqId: managed ? `PIPE-${id}` : `${id}-1052`, type: managed ? 'PIPE' : 'REQ', managedPipelineRole: managed, postingTitle: title, transformedPostingTitle: title.toLowerCase().replace(/[^a-z0-9]+/g, '-'), locations: places, postDateInGMT: new Date(at).toISOString(), homeOffice: home, jobSummary: 'Only the start of the text.' });
  const pRole = (id, { managed = false, home = false } = {}) => ({ positionId: String(id), managedPipelineRole: managed, postingTitle: 'x', jobSummary: 'Say "hello" to a team \\ that ships.', description: 'You build tools other teams use.\nEvery week.', responsibilities: 'Write and review code.', minimumQualifications: 'Knowledge of Python.\nKnowledge of algorithms.', preferredQualifications: 'Swift.', homeOffice: home, locations: [{ name: 'Hyderabad', city: 'Hyderabad', stateProvince: 'Telangana', countryName: 'India' }], postDateInGMT: new Date(T0).toISOString(),
    postingPostLocationData: JSON.stringify({ en_US: { 'postLocation-INDC': { postingDate: '2026-06-02T10:58:43.130+00:00' } }, en_UK: { 'postLocation-INDC': { postingDate: '2026-06-05T10:58:43.130+00:00' } } }) });
  const l1 = C.applePosting(pRow(200600001, 'AI/ML Engineer', { at: Date.parse('2026-12-15T18:55:00.537Z') }));
  check('careers sites, Apple: a role of the list gives its number, place, the moment it went up, and the link the site itself uses', l1.sourceJobId === 'apple:200600001' && l1.company === 'Apple' && l1.url === 'https://jobs.apple.com/en-us/details/200600001-1052/ai-ml-engineer' && l1.location === 'Hyderabad, India' && l1.postedAt === '2026-12-15T18:55:00.537Z' && l1.precision === 'minute' && l1.description === '' && l1.remote === undefined, JSON.stringify(l1));
  const l2 = C.applePosting(pRow(200600002, 'IN-Specialist', { managed: true, places: [pPlace('India')], home: true })), got2 = C.appleDetail(pRole(200600002, { managed: true }));
  check('careers sites, Apple: a role open all year carries the moment of the request as its date in the list, so none is given; its own page has the real one', l2.postedAt === null && l2.precision === 'unknown' && l2.url === 'https://jobs.apple.com/en-us/details/200600002/in-specialist' && l2.location === 'Remote, India' && l2.remote === true && got2.postedAt === '2026-06-02T10:58:43.130Z' && C.applePosting({ postingTitle: 'x' }) === null && C.applePosting(pRow(200600003, ' ')) === null, JSON.stringify([l2.postedAt, got2.postedAt]));
  const got1 = C.appleDetail(C.appleData(pageOf({ jobDetails: { jobsData: pRole(200600001) } })).jobDetails.jobsData);
  check('careers sites, Apple: the whole text comes out of the role\'s own page, under its headings, quotes and backslashes unharmed', got1.text === 'Summary\nSay "hello" to a team \\ that ships.\n\nDescription\nYou build tools other teams use.\nEvery week.\n\nResponsibilities\nWrite and review code.\n\nMinimum Qualifications\nKnowledge of Python.\nKnowledge of algorithms.\n\nPreferred Qualifications\nSwift.' && got1.location === 'Hyderabad, Telangana, India' && C.appleData('<html></html>') === null && C.appleData('window.__staticRouterHydrationData = JSON.parse("{broken') === null, got1.text);
  check('careers sites, Apple: a link with a place\'s code, a title, another country\'s site or only the number is one link; another number is not', ['https://jobs.apple.com/en-us/details/200600001-0836/ai-ml-engineer?team=SFTWR', 'https://jobs.apple.com/en-in/details/200600001', 'https://jobs.apple.com/zh-cn/details/200600001-1052/x'].every(u => canonicalUrl(u) === canonicalUrl(l1.url) && C.appleId(u) === '200600001') && canonicalUrl('https://jobs.apple.com/en-in/details/200600002/x') !== canonicalUrl(l1.url) && C.appleId('https://jobs.apple.com/en-in/search?x=200600001') === null && C.appleUrl('200600001') === 'https://jobs.apple.com/en-us/details/200600001');

  // ---- Apple, pass by pass: two roles open all year first, then 128 others, newest first, 20 a page, some past 60 days
  let allP = [pRow(200500001, 'IN-Specialist', { managed: true }), pRow(200500002, 'IN-Expert', { managed: true }), ...Array.from({ length: 128 }, (_, i) => pRow(200700000 + i, `Software Engineer ${i}`, { at: T0 - i * 15 * H }))]; now = T0; const ap = { codes: { India: 'INDC' }, lists: farRead() }; const pHost = {}; let turn = null; const goneP = new Set();
  answer = u => { if (turn) { const x = turn(u); if (x) return x; } const m = u.match(/details\/(\d+)/); if (m) return goneP.has(m[1]) ? no(404) : ok(pageOf({ jobDetails: { jobsData: pRole(m[1], { managed: m[1].startsWith('2005') }) } })); const p = Number(new URL(u).searchParams.get('page')); if (/team=/.test(u)) { const rows = [pRow(200690001, 'MBA Internships', { at: now - 100 * D })]; return ok(pageOf({ search: { searchResults: p > 1 ? [] : rows, totalRecords: 1, page: p, filters: pWhere(u) } })); } return ok(pageOf({ search: { searchResults: allP.slice((p - 1) * 20, p * 20), totalRecords: allP.length, page: p, filters: pWhere(u) } })); };
  // the place Apple's page says it understood: a code it does not hold is no place, and "IND" is Indianapolis
  const pWhere = u => { const code = new URL(u).searchParams.get('location')?.match(/-([A-Z]+)$/)?.[1]; const at = { INDC: ['India', 1], DEU: ['Germany', 1], IND: ['Indianapolis', 5], NPL: ['Naples', 5], NPLC: ['Nepal', 1] }[code]; return { ...(code ? { locations: at ? [{ code, name: at[0], level: at[1] }] : [] } : {}), ...(/team=internships-STDNT-INTRN/.test(u) ? { teams: [{ code: 'INTRN', teamCode: 'STDNT' }] } : {}) }; };
  const AP = async (more = {}) => { asked = []; const out = await C.appleCareers({ cursor: ap, places, host: pHost, pause: 0, now: () => now, known: () => true, ...more }); now += 30 * MIN; return out; }; const pAsked = () => asked.map(x => x.u.match(/page=(\d+)/)?.[1] ? `p${x.u.match(/page=(\d+)/)[1]}` : x.u.match(/details\/(\d+)/)?.[1]).join();
  r = await AP();
  check('careers sites, Apple: a pass asks for the first page and, on the first read, two more, under Lookout\'s own name', pAsked() === 'p1,p2,p3' && r.length === 60 && asked.every(x => x.u.startsWith('https://jobs.apple.com/en-us/search?location=india-INDC&sort=newest&page=') && /^Lookout\//.test(x.ua)) && says('apple-careers', ap) === 'Still being read, newest first: India (about 60 of 130 entries). Apple lists no remote roles now. Apple lists a role once for each of its places.', `${pAsked()} · ${r.length} · ${says('apple-careers', ap)}`);
  r = await AP(); const next = pAsked(); const noteP = says('apple-careers', ap); r = await AP(); const noteP2 = says('apple-careers', ap), inA = r.find(j => /200690001/.test(j.url)), askedIn = asked.at(-1).u;
  check('older internships, Apple: a country read back to 60 days only has the site\'s own internship list read beside it, whole', askedIn === 'https://jobs.apple.com/en-us/search?location=india-INDC&team=internships-STDNT-INTRN&sort=newest&page=1' && inA?.typeHint === 'Internship' && r.openIds.includes('200690001') && / Apple’s own list of internships is read whole beside it, however old they are: India \(1 entry, 20 Dec\)\./.test(noteP2), `${askedIn} · ${noteP2}`);
  check('careers sites, Apple: the read ends where roles are older than Lookout keeps; after that a pass is one request until the next day', next === 'p1,p4,p5' && /India \(about 100 of 130 entries\)/.test(noteP) && pAsked() === 'p1,p6,p1' && noteP2.startsWith('Read whole back to 60 days ago: India (130 entries, 20 Dec).') && ap.lists.India.walk === null && (await AP(), pAsked()) === 'p1', `${next} · ${noteP} · ${noteP2}`);
  ap.lists.India.fullAt = now; const fresh4 = Array.from({ length: 4 }, (_, i) => pRow(200800000 + i, `Machine Learning Engineer ${i}`)); allP.splice(2, 0, ...fresh4, pRow(200800009, 'Store Leader')); goneP.add('200800001');
  r = await AP({ known: u => !/details\/2008/.test(u), wants: t => !/Store/.test(t) }); const mlOf = i => r.find(j => C.appleId(j.url) === String(200800000 + i));
  check('careers sites, Apple: the texts of up to three new roles are read from their own pages; one taken down meanwhile is left out; a role outside the person\'s field is not asked for', pAsked() === 'p1,200800000,200800001,200800002' && mlOf(0).description.startsWith('Summary\n') && !mlOf(1) && !r.openIds.includes('200800001') && !!mlOf(2).description && mlOf(3).description === '' && r.find(j => j.title === 'Store Leader').description === '', pAsked());
  r = await AP({ due: () => ['200700100', '200700101'].slice(0, 1) }); const stillOpen = r.openIds.includes('200700100') && pAsked() === 'p1,200700100'; goneP.add('200700101'); r = await AP({ due: () => ['200700101'] });
  check('careers sites, Apple: a role its list no longer shows has its own page looked at: there, it is open; gone, it was taken down', stillOpen && r.goneIds.join() === '200700101', JSON.stringify(r.goneIds));
  turn = () => no(403); r = await AP(); const rP = r.rest - (now - 30 * MIN), whyP = r.restWhy; r = await AP(); const quietP = asked.length === 0 && r.idle === true;
  check('careers sites, Apple: refused, it is left alone for six hours, and the reader of texts with it', rP === 6 * H && /^Apple refused the read \(HTTP 403\), so Lookout leaves it alone until \d\d:\d\d\.$/.test(whyP) && quietP && pHost.restUntil === r.rest, `${rP / H} ${whyP}`);
  now = r.rest + 1; turn = () => ok('<html><title>Just a moment...</title></html>'); r = await AP(); const botP = r.restWhy; now = r.rest + 1; turn = () => no(404); r = await AP(); const movedP = r.restWhy; now = r.rest + 1; turn = () => ok(pageOf({ search: { hello: 1 } })); const oddP = await fails(AP()); turn = () => ok('<html>A new site</html>'); const newP = await fails(AP()); turn = null; delete ap.pauseUntil;
  check('careers sites, Apple: a bot check, a list that is gone and a page of another shape are told apart, and close nothing', /asked for a browser check/.test(botP) && /no longer gives its list at the address Lookout reads/.test(movedP) && /does not understand; nothing was changed/.test(oddP) && /does not understand/.test(newP), [botP, movedP, oddP, newP].join(' | '));
  // the background reader of texts: only while the switch is on, one a minute
  { turn = () => ok(pageOf({ jobDetails: { jobsData: { ...pRole(200700001), description: 'You build tools other teams use. '.repeat(12) } } }));
    let on = false, t = T0; const reads = []; const mk = i => ({ id: `p${i}`, title: 'Software Engineer', company: 'Apple', cs: true, type: 'Full-time', url: C.appleUrl(200700000 + i, `${200700000 + i}-1052`, 'software-engineer'), sources: [{ source: 'apple-careers', url: '' }], description: '', location: 'Hyderabad, India', postedAt: new Date(T0 - i * H).toISOString() });
    const jobs = [mk(1), mk(2)]; let text = ''; const rd = new TextReader({ jobs: () => jobs, now: () => t, allowed: () => on, get: u => { reads.push(u); return getPostingJson(u); }, apply: (j, g) => { text = g.text; } });
    const off1 = await rd.step(), cOff = rd.counts(); on = true; const cOn = rd.counts(); const a = await rd.step(); t += 21e3; const b = await rd.step(); t += 61e3; on = false; const c = await rd.step(); const left = jobs[1].textFetch; on = true; t += 6 * MIN; const d2 = await rd.step();
    check('careers sites, Apple: posting texts are read in the background only while the switch is on, one a minute; a role waiting when it is switched off is not marked as tried', off1 === null && cOff.lacking === 2 && cOff.readable === 0 && cOn.readable === 2 && a?.r === 'read' && a.via === 'apple' && /^Summary/.test(text) && b === null && c === null && !left && d2?.r === 'read' && reads.join() === jobs.map(j => j.url).join() && SLOW_HOSTS[C.APPLE_HOST].gap === 60e3, JSON.stringify([off1, cOff, cOn, a, b, c, left, d2, reads])); }

  // ---- the countries: the readers follow the ones they are given at each pass
  { const { COUNTRY_NAMES, ISO3 } = await import('../src/countries.mjs'); const { placesOf } = await import('../src/posting.mjs'); const { inferCountry } = await import('../src/enrich.mjs');
    check('careers sites, countries: every country a profile can name has its three-letter code', COUNTRY_NAMES.every(c => /^[A-Z]{3}$/.test(ISO3[c] || '')) && new Set(Object.values(ISO3)).size === COUNTRY_NAMES.length && Object.keys(ISO3).length === COUNTRY_NAMES.length, COUNTRY_NAMES.filter(c => !ISO3[c]).join());
    const c1 = l => placesOf({ location: l }).map(p => p.c).join('+');
    check('careers sites, countries: a state with a country\'s name in it is not that country', c1('Sydney, New South Wales, Australia') === 'Australia' && c1('Los Lunas, New Mexico, United States') === 'United States' && c1('Cardiff, Wales') === 'United Kingdom' && c1('Mexico City, Mexico') === 'Mexico' && inferCountry('Sydney, New South Wales, Australia') === 'Australia' && inferCountry('Cardiff, Wales') === 'United Kingdom');
    now = T0; const q = (u, k) => new URL(u).searchParams.get(k); const total = { India: 230, 'United States': 1472, Germany: 17, Nepal: 0 };
    // Google: one country a pass, in turn; no more than four searches a pass
    answer = u => { const p = q(u, 'location'), t = q(u, 'target_level') ? 3 : p ? total[p] : 2484; return ok(gList(rowsFrom(700100000 + (p?.length || 0) * 100, Math.min(20, t)), t)); };
    const gc = {}; const did = []; const gp = async list => { asked = []; places = list; const x = await G(gc); did.push(asked.map(a => `${q(a.u, 'location') || '*'}${q(a.u, 'target_level') ? ':' + q(a.u, 'target_level').slice(0, 3) : q(a.u, 'has_remote') ? ':remote' : ''}`).join()); now += 30 * MIN; return x; };
    await gp(['India']); await gp(['India', 'Germany', 'United States']); await gp(['India', 'Germany', 'United States']); await gp(['India', 'Germany', 'United States']); const words3 = says('google-careers', gc);
    check('careers sites, countries, Google: a country added to a profile is read at the next pass, the countries take turns, a pass is never more than four searches, and one whose roles all fit in the first search needs no other', did[0] === 'India,India:INT,India:EAR,*:remote' && did[1] === 'Germany' && did[2] === 'United States,United States:INT,United States:EAR' && did[3] === 'India' && did.every(x => x.split(',').length <= 4) && !/Germany:/.test(did.slice(2).join()), did.join(' | '));
    check('careers sites, countries, Google: the Sources page names each country with its own numbers', /India 20 of 230 \(internships 3 of 3, early career 3 of 3\), Germany 17 of 17, United States 20 of 1,472 \(internships 3 of 3, early career 3 of 3\), remote anywhere/.test(words3), words3);
    await gp(['Nepal']); const none = says('google-careers', gc); places = ['Kenya']; const wait1 = says('google-careers', gc);
    check('careers sites, countries, Google: a country the site has nothing for is said, and so is one not read yet', did.at(-1) === 'Nepal' && /Google lists no roles in Nepal now\./.test(none) && /Not read yet: Kenya\./.test(wait1), `${did.at(-1)} | ${none} | ${wait1}`);
    const gw = {}; asked = []; places = []; await G(gw); check('careers sites, countries, Google: with no country in any profile only the remote roles are read, and the Sources page says why and how to have a country read', asked.length === 1 && asked[0].u.endsWith('/results?has_remote=true&sort_by=date') && /^No profile names a country from Lookout’s list, so only Google’s remote roles are read\. Set the country you live in on your profile, and that country’s roles are read too\. .*only: remote anywhere 20 of 2,484\.$/.test(says('google-careers', gw)), says('google-careers', gw));

    // Microsoft: a list for each country, each with its own progress; one page a pass
    const lists = { India: 34, Germany: 24, Nepal: 0 }; answer = u => { const id = q(u, 'position_id'); if (id) return mText(Number(id)); const p = q(u, 'location'), n = p ? lists[p] : 1997, s = Number(q(u, 'start')); return mList(Array.from({ length: Math.max(0, Math.min(10, n - s)) }, (_, i) => mRow(M0 + 9000 + (p?.length || 0) * 100 + s + i, `Engineer ${p} ${s + i}`, { places: [`${p || 'United States'}, Multiple Locations, Multiple Locations`], at: T0 - (s + i) * H })), n); };
    const mc = { lists: farRead() }; const pass = async list => { asked = []; places = list; const x = await C.microsoftCareers({ cursor: mc, places, pause: 0, again: 0, wants: () => false, now: () => now }); now += 10 * MIN; return Object.assign(x, { at: asked.map(a => `${q(a.u, 'location') || '*'}@${q(a.u, 'start')}`).join() }); };
    const m2 = []; for (let i = 0; i < 9; i++) m2.push((await pass(['India', 'Germany', 'Nepal'])).at); const said2 = says('microsoft-careers', mc);
    check('careers sites, countries, Microsoft: the newest page of each country first, then down their lists in turn, one page a pass', m2.join() === 'India@0,Germany@0,Nepal@0,India@8,India@0,Germany@8,India@16,Germany@16,Germany@0', m2.join());
    check('careers sites, countries, Microsoft: the Sources page says what is read whole, what is still being read, and where the site has nothing', /Read whole back to 60 days ago: Germany \(24 roles, 20 Dec\)\. Still being read, newest first: India \(about 26 of 34 roles\)\. Microsoft lists no roles in Nepal now\. Microsoft lists no remote roles now\. The countries take turns: the newest roles of each are read about every 3 hours, the remote roles about every 5 hours\.$/.test(said2), said2);
    await pass(['Germany']); const kept = JSON.stringify(mc.lists.India); const back = await pass(['India']);
    check('careers sites, countries, Microsoft: a country taken out of the profiles keeps its progress and closes nothing; put back, its list goes on where it was', /"next":24/.test(kept) && back.at === 'India@24' && !back.goneIds.length && !!mc.lists.India.fullAt, `${kept.slice(0, 200)} | ${back.at}`);
    const mw = {}; asked = []; for (let i = 0; i < 3; i++) { await C.microsoftCareers({ cursor: mw, places: [], pause: 0, wants: () => false, now: () => now }); now += 10 * MIN; }
    places = []; check('careers sites, countries, Microsoft: with no country, the remote roles only', asked.length === 3 && asked.every(a => !/location=/.test(a.u) && /filter_work_site=/.test(a.u)) && /^Microsoft limits .* No profile names a country from Lookout’s list, so only Microsoft’s remote roles are read\./.test(says('microsoft-careers', mw)), says('microsoft-careers', mw));

    // Amazon: by code, and no more than the site gives out of one list
    const hits = { IND: 520, DEU: 90, USA: 10000 }; answer = u => { const code = q(u, 'normalized_country_code[]'), n = code ? hits[code] : 10000, s = Number(q(u, 'offset')); return s + 100 > 10000 ? ok({ error: 'Cannot return more than 10000 results at once', jobs: null, hits: 0 }) : ok({ error: null, hits: n, jobs: Array.from({ length: Math.max(0, Math.min(100, n - s)) }, (_, i) => aRow(10800000 + s + i, `Engineer ${s + i}`, { places: [aPlace('Berlin', '', 'ONSITE', code || 'USA')] })) }); };
    const ac = { lists: farRead() }; const apass = async list => { asked = []; places = list; const x = await C.amazonCareers({ cursor: ac, places, pause: 0, now: () => now }); now += 30 * MIN; return Object.assign(x, { at: asked.map(a => `${q(a.u, 'normalized_country_code[]') || '*'}@${q(a.u, 'offset')}`).join() }); };
    const a1c = (await apass(['India', 'Germany'])).at, a2c = (await apass(['India', 'Germany'])).at; let passes = 0; while (passes++ < 40 && !ac.lists['United States']?.fullAt) await apass(['United States']); const usa = says('amazon-careers', ac);
    check('careers sites, countries, Amazon: each country by its code, in turn, never more than five pages a pass', a1c === 'IND@0,IND@95,DEU@0,IND@190,IND@285' && a2c === 'IND@0,IND@380,IND@475', `${a1c} | ${a2c}`);
    check('careers sites, countries, Amazon: the read stops where the site stops giving out more, and the Sources page says so', passes === 27 && usa.startsWith('Read whole: United States (the first 10,000 roles, the most Amazon gives out, 21 Dec).'), `${passes} · ${usa}`);
    const aw = {}; asked = []; await C.amazonCareers({ cursor: aw, places: [], pause: 0, now: () => now }); places = []; check('careers sites, countries, Amazon: with no country, the remote roles only', asked.length === 5 && asked.every(a => /base_query=Virtual/.test(a.u) && !/country_code/.test(a.u)) && /^No profile names a country from Lookout’s list, so only Amazon’s remote roles are read\./.test(says('amazon-careers', aw)), says('amazon-careers', aw));

    // Apple: a country by its code, a C after it where a city has the three letters; a place the page did not understand is not read
    answer = u => { const w = pWhere(u), n = { INDC: 45, DEU: 30, NPLC: 0 }[w.locations?.[0]?.code] ?? 6774, p = Number(q(u, 'page')); return ok(pageOf({ search: { searchResults: Array.from({ length: Math.max(0, Math.min(20, n - (p - 1) * 20)) }, (_, i) => pRow(200900000 + p * 100 + i, `Engineer ${i}`)), totalRecords: n, page: p, filters: w } })); };
    const pc = { lists: farRead() }; const ppass = async (list, cur = pc) => { asked = []; places = list; const x = await C.appleCareers({ cursor: cur, places, pause: 0, known: () => true, now: () => now }); now += 30 * MIN; return Object.assign(x, { at: asked.map(a => `${q(a.u, 'location') || '*'}@${q(a.u, 'page')}`).join() }); };
    const p1c = (await ppass(['India'])).at, p2c = await ppass(['Germany', 'Nepal']), p3c = await ppass(['Germany', 'Nepal']); const pSaid = says('apple-careers', pc), p4c = await ppass(['Kazakhstan']), kz = says('apple-careers', pc);
    check('careers sites, countries, Apple: a code that is a city\'s is noticed and the country\'s own asked for, once; it is remembered', p1c === 'india-IND@1,india-INDC@1,india-INDC@2,india-INDC@3' && p2c.at === 'germany-DEU@1,germany-DEU@2,nepal-NPL@1,nepal-NPLC@1' && pc.codes.Nepal === 'NPLC', `${p1c} | ${p2c.at} | ${p3c.at}`);
    check('careers sites, countries, Apple: a country with no roles, or that Apple does not list, is said, and nothing of another place is taken for it', /Germany \(30 entries/.test(pSaid) && /Apple lists no roles in Nepal now\./.test(pSaid) && p4c.length === 0 && p4c.at === 'kazakhstan-KAZ@1,kazakhstan-KAZC@1' && /Apple’s job search does not know Kazakhstan, so nothing is read there; its remote roles are read all the same\./.test(kz), `${pSaid} | ${p4c.at} | ${kz}`);
    const pw = await ppass([], {}); check('careers sites, countries, Apple: with no country, the remote roles only', asked.length === 1 && /homeOffice=true/.test(asked[0].u) && pw.at === '*@1', JSON.stringify(asked));

    // the remote roles, wherever they are
    const site = new Set(); const far = async (run, cur, list) => { asked = []; places = list; const x = await run({ cursor: cur, places, pause: 0, again: 0, wants: () => false, known: () => true, now: () => now }); now += 30 * MIN; site.add(cur); return Object.assign(x, { at: asked.map(a => a.u) }); }; const isFar = u => /filter_work_site=|base_query=Virtual|homeOffice=true/.test(u);
    answer = u => { const r = /filter_work_site=/.test(u); const l = mRow(M0 + (r ? 9500 : 9600), 'Cloud Engineer', { places: r ? ['United States, Multiple Locations, Multiple Locations', 'Canada, Ontario, Toronto'] : ['India, Karnataka, Bangalore'] }); return ok({ status: 200, data: { positions: [l], count: 1, appliedFilters: r ? { workSite: ['0 days / week in-office – remote'] } : { includeRemote: ['1'] } } }); };
    const mr = {}, r1 = await far(C.microsoftCareers, mr, ['India']), r2 = await far(C.microsoftCareers, mr, ['India']), r3 = await far(C.microsoftCareers, mr, ['India']); now += 3 * H; const r4 = await far(C.microsoftCareers, mr, ['India']);
    check('careers sites, remote, Microsoft: its remote roles are read wherever they are, each with the places it is limited to; again every three hours, the country in between', !isFar(r1.at[0]) && r1[0].location === 'Bangalore, Karnataka, India' && r1[0].remote === undefined && new URL(r2.at[0]).searchParams.get('filter_work_site') === '0 days / week in-office – remote' && !/location=/.test(r2.at[0]) && r2[0].remote === true && r2[0].location === 'Remote, United States (multiple locations); Remote, Toronto, Ontario, Canada' && !isFar(r3.at[0]) && isFar(r4.at[0]) && /remote anywhere \(1 roles?, /.test(says('microsoft-careers', mr)), JSON.stringify([r2[0], r1.at, r3.at, r4.at, says('microsoft-careers', mr)]));
    answer = () => ok({ status: 200, data: { positions: [mRow(M0 + 9601, 'Cloud Engineer')], count: 1997, appliedFilters: { includeRemote: ['1'] } } }); const mr2 = { lists: { India: { at: now, fullAt: now, count: 5 } } }; const r5 = await far(C.microsoftCareers, mr2, ['India']);
    check('careers sites, remote, Microsoft: if the site stops knowing the filter and answers with every role, none is taken for a remote one', isFar(r5.at[0]) && r5.length === 0 && r5.openIds.length === 0 && mr2.lists.remote.count === 0);
    answer = u => { const r = isFar(u); return ok({ error: null, hits: 2, jobs: [aRow(10950001, 'Cloud Architect', { places: [JSON.stringify({ city: 'Virtual', normalizedStateName: '', normalizedCountryName: r ? 'Poland' : 'India', type: 'VIRTUAL' })] }), aRow(10950002, 'Virtual Reality Engineer')] }); };
    const ar = {}, q1 = await far(C.amazonCareers, ar, ['Germany']);
    check('careers sites, remote, Amazon: found by its word "Virtual", and kept only where a place of the role is a virtual one', q1.at.length === 2 && isFar(q1.at[1]) && !/country_code/.test(q1.at[1]) && ar.lists.remote.count === 2 && /remote anywhere \(2 roles with the word “Virtual”, /.test(says('amazon-careers', ar)) && q1.find(j => /10950001/.test(j.url)).location === 'Remote, Poland' && (await C.amazonCareers({ cursor: { lists: { Germany: { at: now, fullAt: now } } }, places: ['Germany'], pause: 0, now: () => now })).map(j => j.location).join() === 'Remote, Poland', JSON.stringify([q1.at, q1.map(j => j.location), says('amazon-careers', ar)]));
    answer = u => ok(pageOf({ search: { searchResults: isFar(u) ? [pRow(200950001, 'Engineer', { home: true, places: [pPlace('Paris')] }), pRow(200950001, 'Engineer', { home: true, places: [pPlace('Lyon')] })] : [pRow(200950002, 'Engineer')], totalRecords: isFar(u) ? 2 : 1, page: 1, filters: pWhere(u) } }));
    const pr = {}, h1 = await far(C.appleCareers, pr, ['Germany']);
    check('careers sites, remote, Apple: its "home office" roles are read wherever they are, one role with all its places', h1.at.length === 2 && isFar(h1.at[1]) && h1.length === 2 && h1.find(j => j.remote).location === 'Remote, Paris, India; Remote, Lyon, India', JSON.stringify([h1.at, h1.map(j => j.location)]));
    const none1 = {}; places = []; const h2 = await far(C.appleCareers, none1, []); check('careers sites, remote: read with no country in any profile too', h2.at.length === 1 && isFar(h2.at[0]) && h2.length === 1 && /^No profile names a country .*remote anywhere/.test(says('apple-careers', none1)), says('apple-careers', none1));

    // ---- an employer that is not in someone's country (R-4.1-23): the same cases on each site, with a small world of made-up roles
    { const CC = { Germany: ['DE', 'DEU'], India: ['IN', 'IND'], Nepal: ['NP', 'NPL'], Kenya: ['KE', 'KEN'], 'United States': ['US', 'USA'] }; let world = {}, hits = []; const clock = now;
      const all = (name, n, from, more = {}) => Array.from({ length: n }, (_, i) => ({ id: from + i, at: [name], ...more })); const BASE = { Germany: 710000100, India: 710000200, 'United States': 710000300, far: 710000400, Kenya: 710000500 };
      const late = () => { throw new DOMException('timed out', 'TimeoutError'); };
      const SITES = {
        'google-careers': { run: C.googleCareers, where: u => q(u, 'location'), role: u => C.googleId(u), from: () => 0, far: u => /has_remote=true/.test(u), sub: u => /target_level=/.test(u), id: j => C.googleId(j.url),
          list: (rows, n) => ok(gList(rows.map(r => { const x = gRow(String(r.id), `Engineer ${r.id}`); x[9] = r.at.map(p => [`Town, ${p}`, [], null, null, null, CC[p][0]]); return x; }), n)), unknown: () => ok(`<html><script>AF_initDataCallback({key: 'ds:1',  data:[3],errorHasStatus: true,});</script></html>`), shape: () => ok('<html>new design</html>') },
        'microsoft-careers': { run: C.microsoftCareers, where: u => q(u, 'location'), role: () => null, from: u => Number(q(u, 'start')), far: u => /filter_work_site=/.test(u), size: 10, step: 8, id: j => String(Number(C.microsoftId(j.url)) - M0),
          list: (rows, n, u) => ok({ status: 200, data: { positions: rows.map(r => ({ ...mRow(M0 + r.id, `Engineer ${r.id}`, { places: r.at.map(p => `${p}, State, Town`) }), standardizedLocations: r.at.map(p => `Town, ST, ${CC[p][0]}`) })), count: n, appliedFilters: /filter_work_site=/.test(u) ? { workSite: ['0 days / week in-office – remote'] } : {} } }), unknown: null, shape: () => ok({ status: 200, data: { roles: [] } }) },
        'amazon-careers': { run: C.amazonCareers, where: u => ({ DEU: 'Germany', IND: 'India', NPL: 'Nepal', KEN: 'Kenya' })[q(u, 'normalized_country_code[]')], role: () => null, from: u => Number(q(u, 'offset')), far: u => /base_query=Virtual/.test(u), size: 100, step: 95, id: j => C.amazonId(j.url),
          list: (rows, n, u) => ok({ error: null, hits: n, jobs: rows.map(r => aRow(r.id, `Engineer ${r.id}`, { places: r.at.map(p => aPlace('Town', 'State', /base_query/.test(u) ? 'VIRTUAL' : 'ONSITE', CC[p][1])) })) }), unknown: null, shape: () => ok({ error: null, roles: [] }) },
        'apple-careers': { run: C.appleCareers, where: u => ({ DEU: 'Germany', IND: 'India', NPL: 'Nepal', KEN: 'Kenya' })[String(q(u, 'location')).split('-').at(-1).slice(0, 3)], role: () => null, from: u => (Number(q(u, 'page')) - 1) * 20, far: u => /homeOffice=true/.test(u), size: 20, step: 20, id: j => C.appleId(j.url),
          list: (rows, n, u) => { const code = String(q(u, 'location')).split('-').at(-1); return ok(pageOf({ search: { searchResults: rows.map(r => ({ ...pRow(r.id, `Engineer ${r.id}`, { home: /homeOffice/.test(u) }), locations: r.at.map(p => ({ city: 'Town', stateProvince: '', countryName: p, countryID: `iso-country-${CC[p][1]}` })) })), totalRecords: n, page: 1, filters: q(u, 'location') ? { locations: [{ code, level: 1 }] } : {} } })); },
          unknown: () => ok(pageOf({ search: { searchResults: [], totalRecords: 0, page: 1, filters: { locations: [] } } })), shape: () => ok(pageOf({ search: { roles: [] } })) },
      };
      for (const [id, X] of Object.entries(SITES)) {
        const who = { 'google-careers': 'Google', 'microsoft-careers': 'Microsoft', 'amazon-careers': 'Amazon', 'apple-careers': 'Apple' }[id], label = `a country without the employer, ${who}`;
        answer = u => { const role = X.role(u); if (role) return no(404); const p = X.where(u), what = X.far(u) ? world.far : world[p]; hits.push(`${X.far(u) ? 'far' : p}${X.sub?.(u) ? '+' : ''}@${X.from(u)}`); if (typeof what === 'function') return what(u); const rows = X.sub?.(u) ? [] : what || []; return X.list(rows.slice(X.from(u), X.from(u) + (X.size || 20)), rows.length, u); };
        const go = async (cur, list) => { hits = []; places = list; const x = await X.run({ cursor: cur, places, pause: 0, again: 0, wants: () => false, known: () => true, now: () => now }); now += 31 * MIN; return Object.assign(x, { hits: hits.join() }); };
        const some = async (cur, list, times) => { const out = { ids: new Set(), gone: [], hits: [], ok: true, rest: 0 }; for (let i = 0; i < times; i++) try { const x = await go(cur, list); for (const j of x) out.ids.add(X.id(j)); out.gone.push(...x.goneIds); out.hits.push(x.hits); if (x.problem) out.ok = false; out.rest ||= x.rest; } catch (e) { out.ok = String(e.message); } return out; };
        const has = (out, n) => Array.from({ length: 3 }, (_, i) => String(BASE[n] + i)).every(k => out.ids.has(k)), DAYS = 31 * D; now = T0;
        world = { Germany: all('Germany', 3, BASE.Germany), India: all('India', 3, BASE.India), far: all('United States', 3, BASE.far) };

        // 1. the site does not know the country (Microsoft and Amazon answer such a one like one with nothing there)
        world.Nepal = X.unknown || []; const c1 = {}, r1 = await some(c1, ['Nepal'], 4), w1 = says(id, c1), n1 = r1.hits.join().split('Nepal').length - 1; now += DAYS; world.Nepal = [{ id: 710000600, at: ['Nepal'] }]; const r1b = await some(c1, ['Nepal'], 3);
        check(`${label}: ${X.unknown ? 'one its job search does not know is asked for once, not again for a month' : 'one with no list there gives nothing'}; the row says so, the remote roles are read, and nothing is in error`, r1.ok === true && has(r1, 'far') && r1.ids.size === 3 && !r1.gone.length && (X.unknown ? w1.includes(`${who}’s job search does not know Nepal, so nothing is read there; its remote roles are read all the same.`) && n1 === (id === 'apple-careers' ? 2 : 1) : w1.includes(`${who} lists no roles in Nepal now.`)) && r1b.ids.has('710000600') && !/does not know|lists no roles/.test(says(id, c1)), JSON.stringify([r1.ok, [...r1.ids], r1.hits, w1, [...r1b.ids], says(id, c1)]));
        // 2. the country is there and has nothing today
        world.Kenya = []; const c2 = {}, r2 = await some(c2, ['Kenya'], 4), w2 = says(id, c2); world.Kenya = all('Kenya', 3, BASE.Kenya); const r2b = await some(c2, ['Kenya'], 4);
        check(`${label}: no roles there today is a normal answer, said in words, and asked for again`, r2.ok === true && has(r2, 'far') && r2.ids.size === 3 && w2.includes(`${who} lists no roles in Kenya now.`) && r2.hits.filter(h => /Kenya/.test(h)).length > 1 && has(r2b, 'Kenya') && !/lists no roles/.test(says(id, c2)), JSON.stringify([r2.ok, r2.hits, w2, says(id, c2)]));
        // 3. asked for a country, the site answers with every role; or slips in one from elsewhere
        world.Nepal = all('United States', 3, BASE['United States']); const c3 = {}, r3 = await some(c3, ['Nepal', 'Germany'], 4), w3 = says(id, c3); world.Germany = [...all('Germany', 3, BASE.Germany), { id: 710000700, at: ['United States'] }, { id: 710000701, at: ['United States', 'Germany'] }]; const r3b = await some({}, ['Germany'], 3); world.Germany = all('Germany', 3, BASE.Germany);
        check(`${label}: roles that are not in the country asked for are not taken as its, and the row says so`, r3.ok === true && !has(r3, 'United States') && r3.ids.size === 6 && has(r3, 'Germany') && has(r3, 'far') && w3.includes(`Asked for Nepal, ${who} answered with roles elsewhere, so none of them was taken as being there.`) && !r3b.ids.has('710000700') && r3b.ids.has('710000701') && has(r3b, 'Germany'), JSON.stringify([r3.ok, [...r3.ids], w3, [...r3b.ids]]));
        // 4 and 5. one of several cannot be read: no page, an empty one, one of another shape, a server's fault
        const bad = {}; for (const [how, what] of [['late', late], ['empty', () => ok('')], ['shape', X.shape], ['fault', () => no(500)]]) { world.Nepal = what; const c = {}, r4 = await some(c, ['Nepal', 'Germany', 'India'], 5), w4 = says(id, c); world.Nepal = []; const w4b = (await some(c, ['Nepal', 'Germany', 'India'], 5), says(id, c));
          bad[how] = r4.ok === true && has(r4, 'Germany') && has(r4, 'India') && has(r4, 'far') && !r4.gone.length && !r4.rest && /The last read of Nepal did not work \([^)]+\); it is asked for again at its next turn\./.test(w4) && !/last read of (?!Nepal)/.test(w4) && !/did not work/.test(w4b) || [r4.ok, [...r4.ids], r4.hits, r4.gone, r4.rest, w4, w4b]; }
        check(`${label}: one country that cannot be read (no answer in time, an empty page, another shape, a fault there) leaves the others and the remote roles in place, closes nothing, and is named in the row until it works`, Object.values(bad).every(x => x === true), JSON.stringify(bad));
        world.Nepal = late; world.far = late; const alone = {}, r5 = await some(alone, ['Nepal'], 2); world.far = all('United States', 3, BASE.far); world.Nepal = () => no(429); const c6 = {}, r6 = await some(c6, ['Germany', 'Nepal'], 4);
        check(`${label}: when nothing at all can be read that is the site's fault and is told as one; a refusal for one country rests the whole site`, r5.ok === 'the site did not answer' && !r5.gone.length && r6.rest > 0 && r6.hits.some(h => /Nepal@0$/.test(h)), JSON.stringify([r5.ok, r6.rest, r6.hits]));
        { // a refusal is the site's, not the country's: it is the first to be asked for after the rest; refused there again, the next one is
          let no4 = true; world = { Germany: all('Germany', 3, BASE.Germany), India: all('India', 3, BASE.India), Nepal: () => (no4 ? no(429) : ok('')), far: [] }; const c = {}, next = []; for (let i = 0; i < 300 && next.length < 6; i++) { const h = (await go(c, ['Germany', 'Nepal', 'India']).catch(() => ({ hits: hits.join() }))).hits; const at = h.split(',').filter(x => /@0$/.test(x) && !/^far|\+/.test(x)).map(x => x.split('@')[0]); if (at.length) next.push([...new Set(at)].at(0)); }
          check(`${label}: a country the site refused has its turn again after the rest, once, so that it does not wait a whole round and holds up no other`, next.slice(0, 3).join() === 'Germany,Nepal,Nepal' && next.slice(3).some(p => p !== 'Nepal'), JSON.stringify(next)); }
        world.Nepal = []; { const stored = [{ id: 'x', url: id === 'google-careers' ? C.googleUrl('710000900') : id === 'microsoft-careers' ? C.microsoftUrl(String(M0 + 900)) : id === 'amazon-careers' ? C.amazonUrl('710000900') : C.appleUrl('710000900'), sources: [{ source: id }] }]; const c = {}; let closed = 0; for (const what of [[], X.unknown || [], late, () => ok(''), X.shape]) { world.Nepal = what; const x = await go(c, ['Nepal', 'Germany']).catch(() => ({ openIds: [], goneIds: [] })); closed += C.settleChecks(stored, id, c, x, now).close.length; }
          check(`${label}: a stored role of a country that is empty, unknown or cannot be read is never closed for it`, closed === 0); }
        // 6. one role in two countries' lists and among the remote ones
        { const both = { id: 710000800, at: ['Germany', 'India'] }; world = { Germany: [both], India: [both], far: [both, ...all('United States', 2, BASE.far)] }; const { dir } = await makeData(); const st = new Store(dir); await st.load(); const c = {}, before = st.state.jobs.length; let rows = 0;
          for (let i = 0; i < 4; i++) for (const p of await go(c, ['Germany', 'India'])) { if (String(X.id(p)) === '710000800') rows++; st.ingest({ ...p, source: id, title: `Software Engineer ${X.id(p)}` }); }
          const mine = st.state.jobs.filter(j => /710000800\b/.test(j.url) || j.url.endsWith(String(M0 + 710000800))); check(`${label}: a role in two countries' lists and among the remote roles is one role with all its places`, rows >= 3 && mine.length === 1 && st.state.jobs.length === before + 3 && /Germany/.test(mine[0].location) && /India/.test(mine[0].location) && (id === 'google-careers' || mine[0].workMode === 'Remote' || mine[0].remote === true), JSON.stringify([rows, mine.map(j => [j.location, j.workMode, j.remote]), st.state.jobs.length - before])); st.db?.close(); removeDir(dir); }
        // 7. a country changed while its list is half read
        if (X.step) { const n = X.size * 40; world = { Germany: all('Germany', n, 720000000), India: all('India', 3, BASE.India), far: [] }; const c = {}; await some(c, ['Germany'], 3); const half = c.lists.Germany.walk?.next, mark = JSON.stringify([half, c.lists.Germany.fullAt]);
          const away = await some(c, ['India'], 3), untouched = JSON.stringify([c.lists.Germany.walk?.next, c.lists.Germany.fullAt]) === mark, wAway = says(id, c); const back = await some(c, ['Germany'], 2), went = back.hits.join().split(',').filter(h => /Germany/.test(h) && !/@0$/.test(h))[0]; now += 5 * D; const later = await some(c, ['Germany'], 4);
          const at = id === 'apple-careers' ? (half - 1) * 20 : half, from = later.hits.join().split(',').filter(h => /Germany/.test(h)).map(h => Number(h.split('@')[1])).slice(0, 2);
          check(`${label}: a country taken off the profile while its list is half read mixes nothing in and loses nothing; back within days it goes on where it was, and after that from the top`, half > 0 && !c.lists.Germany.fullAt && [...away.ids].every(k => Number(k) < 720000000) && has(away, 'India') && untouched && !/Germany/.test(wAway) && !back.gone.length && went === `Germany@${at}` && from[0] === 0 && from[1] <= X.step, JSON.stringify([half, mark, [...away.ids], wAway, went, at, from]));
        } else { world = { Germany: all('Germany', 25, 720000000), India: all('India', 3, BASE.India), far: [] }; const c = {}; await some(c, ['Germany'], 2); const kept = JSON.stringify(c.lists.Germany); const away = await some(c, ['India'], 2); check(`${label}: a country taken off the profile leaves what is known of it as it was, and mixes nothing into another's`, JSON.stringify(c.lists.Germany) === kept && [...away.ids].every(k => Number(k) < 720000000) && !/Germany/.test(says(id, c)), JSON.stringify([...away.ids])); }
      }
      // twenty-one countries at once, the most a profile can name: how long each waits, and what the row says about it (R-4.1-24)
      { const CODES = 'Germany DE,Ireland IE,United Kingdom GB,Netherlands NL,France FR,Spain ES,Portugal PT,Italy IT,Poland PL,Sweden SE,Austria AT,Belgium BE,Denmark DK,Finland FI,Czech Republic CZ,Romania RO,Greece GR,Hungary HU,Estonia EE,Luxembourg LU,Switzerland CH'.split(',').map(x => [x.slice(0, -3), x.slice(-2)]); const { ISO3 } = await import('../src/countries.mjs'), by3 = Object.fromEntries(CODES.map(([p]) => [ISO3[p], p])), list = CODES.map(([p]) => p); for (const [p, two] of CODES) CC[p] = [two, ISO3[p]];
        const mean = a => a.reduce((x, y) => x + y, 0) / a.length, near = (said, real, most = 1.7) => said >= real * 0.6 && said <= real * most, hours = (t, re) => { const m = re.exec(t); return m ? Number(m[1] || 1) * (/day/.test(m[0]) ? 24 : /minute/.test(m[0]) ? 1 / 60 : 1) : NaN; };
        for (const [id, X] of Object.entries(SITES)) { const who = { 'google-careers': 'Google', 'microsoft-careers': 'Microsoft', 'amazon-careers': 'Amazon', 'apple-careers': 'Apple' }[id], label = `twenty-one countries, ${who}`;
          const where = u => (id === 'amazon-careers' ? by3[q(u, 'normalized_country_code[]')] : id === 'apple-careers' ? by3[String(q(u, 'location')).split('-').at(-1).slice(0, 3)] : q(u, 'location')); let seen = [];
          answer = u => { if (X.role(u) || /details|position_id/.test(u)) return no(404); const p = X.far(u) ? 'far' : where(u), n = id === 'google-careers' ? 25 : X.size + 5, from = X.from(u); if (!X.sub?.(u)) seen.push({ p, from, t: now }); const at = p === 'far' ? 'France' : p, k = 730000000 + (p === 'far' ? 90 : list.indexOf(p)) * 1000; const x = X.list(Array.from({ length: Math.max(0, Math.min(X.size || 20, n - from)) }, (_, i) => ({ id: k + from + i, at: [at] })), n, u); return x; };
          const step = (id === 'microsoft-careers' ? 10 : 30) * MIN, run = async homes => { now = T0; seen = []; asked = []; const c = {}; while (now < T0 + 5 * D) { await X.run({ cursor: c, places: list, homes, pause: 0, again: 0, wants: () => false, known: () => true, now: () => now }); now += step; } const top = {}; for (const e of seen) if (!e.from) (top[e.p] ||= []).push(e.t); const real = Date.now; Date.now = () => now; const words = C.careersNote(id, c, list, [], homes); Date.now = real; return { c, top, asked: asked.length, words }; };
          const wait = (top, p) => { const t = top[p].filter(x => x > T0 + 2 * D); return t.slice(1).map((x, i) => (x - t[i]) / H); }; const plain = await run([]), r = await run(['Germany']), home = wait(r.top, 'Germany'), far = wait(r.top, 'far'), rest = list.slice(1).flatMap(p => wait(r.top, p)), firsts = list.map(p => r.top[p][0]);
          check(`${label}: each is read, the home country first; after that home comes at least every ${id === 'microsoft-careers' ? 'hour and a half' : 'two hours'}, the remote roles every ${id === 'google-careers' ? 'eight' : 'three'}, and no country waits longer than ${id === 'microsoft-careers' ? 'half a day' : '18 hours'}`,
            firsts.every(Boolean) && Math.min(...firsts) === r.top.Germany[0] && Math.max(...home) <= (id === 'microsoft-careers' ? 1.7 : 2.1) && Math.max(...far) <= (id === 'google-careers' ? 9.1 : 3.6) && Math.max(...rest) <= (id === 'microsoft-careers' ? 12.5 : 18), JSON.stringify([Math.max(...home), Math.max(...far), Math.max(...rest)]));
          const day1 = p => { const t = r.top[p].filter(x => x <= T0 + D); return Math.max(...t.slice(1).map((x, i) => (x - t[i]) / H)); }, hMax = { Google: 2.1, Microsoft: 3.1, Amazon: 2.1, Apple: 2.1 }[who], fMax = who === 'Google' ? 9.1 : who === 'Microsoft' ? 4.6 : 3.6;
          check(`${label}: it is so from the first round on, while there are countries never read`, day1('Germany') <= hMax && day1('far') <= fMax, JSON.stringify([day1('Germany'), day1('far')]));
          check(`${label}: no more requests than when all take strict turns`, r.asked <= plain.asked * 1.03, `${r.asked} ${plain.asked}`);
          const said = [hours(r.words, /in Germany are read about every (\d*) ?(hours?|days?|minutes)/), hours(r.words, /those in each of the other 20 countries about every (\d*) ?(hours?|days?)/), hours(r.words, id === 'google-careers' ? /remote anywhere is read about every (\d*) ?(hours?|days?)/ : /the remote roles about every (\d*) ?(hours?|days?)/)];
          check(`${label}: the row says roughly how often each is read, and it is so`, [home, rest, far].every((x, i) => near(said[i], mean(x), id === 'microsoft-careers' ? 2 : 1.7)), // (Microsoft's words count on the refusals it gives, and here it gives none)
             JSON.stringify([said, mean(home), mean(rest), mean(far), r.words.slice(-420)]));
        }
        now = T0; const few = p => C.careersNote('apple-careers', { pass: 1, lists: { remote: { at: now, fullAt: now, count: 3 }, ...Object.fromEntries(p.map(x => [x, { at: now, fullAt: now, count: 3 }])) } }, p, [], p.slice(0, 1));
        check('careers sites, countries: one country alone has no word about turns; two take them evenly', !/take turns/.test(few(['Germany'])) && /The countries take turns: the newest roles of each are read about every hour, the remote roles about every 3 hours\./.test(few(['Germany', 'France'])), few(['Germany', 'France']));
        const two = {}; let hit = []; answer = u => { hit.push(q(u, 'location') || 'far'); return X0(u); }; const X0 = u => SITES['google-careers'].list([], 0, u); for (let i = 0; i < 80; i++) { await C.googleCareers({ cursor: two, places: list, homes: ['Germany', 'Poland', 'Spain'], pause: 0, now: () => now }); now += 30 * MIN; }
        const share = p => hit.slice(40).filter(x => x === p).length; check('careers sites, countries: three people\'s home countries share the head start, so the others still have most of the turns', share('Germany') >= 3 && share('Poland') >= 3 && share('Spain') >= 3 && list.every(p => share(p) >= 1) && share('Germany') + share('Poland') + share('Spain') <= hit.slice(40).length / 2, JSON.stringify(Object.fromEntries(list.map(p => [p, share(p)]))));
      }
      // every country a profile can name, on every site: what is asked for it
      { const { COUNTRY_NAMES, ISO3 } = await import('../src/countries.mjs'); const wrong = []; for (const [id, X] of Object.entries(SITES)) for (const p of COUNTRY_NAMES) { const urls = []; answer = u => { urls.push(u); return no(500); }; await X.run({ cursor: { lists: { remote: { at: T0 + 999 * D, turn: T0 + 999 * D } } }, places: [p], pause: 0, again: 0, now: () => T0 }).catch(() => { });
          const u = new URL(urls[0]).searchParams, is = { 'google-careers': u.get('location') === p, 'microsoft-careers': u.get('location') === p, 'amazon-careers': u.get('normalized_country_code[]') === ISO3[p], 'apple-careers': u.get('location') === `${p.toLowerCase().replaceAll(' ', '-')}-${ISO3[p]}` }[id]; if (!is) wrong.push(`${id} ${p}: ${urls[0]}`); }
        check('careers sites, countries: each of the 82 countries has its own address on each of the four sites', COUNTRY_NAMES.length === 82 && !wrong.length, wrong.slice(0, 3).join(' | ')); }
      { const { placesOf } = await import('../src/posting.mjs'); const where = l => placesOf({ location: l }).map(p => p.c).join('+'); CC.Georgia = ['GE', 'GEO']; const g = Object.entries(SITES).map(([id, X]) => { let l = ''; if (id === 'google-careers') { const x = gRow('710000999', 'x'); x[9] = [['Georgia', [], null, null, null, 'GE']]; l = C.googlePosting(x).location; } else if (id === 'microsoft-careers') l = C.microsoftPlace('Georgia, Multiple Locations, Multiple Locations'); else if (id === 'amazon-careers') l = C.amazonPosting(aRow(710000999, 'x', { places: [JSON.stringify({ city: 'Virtual', normalizedCountryName: 'Georgia', normalizedCountryCode: 'GEO', type: 'VIRTUAL' })] })).location; else l = C.applePosting(pRow(710000999, 'x', { places: [{ level: 1, countryName: 'Georgia', countryID: 'iso-country-GEO' }] })).location; return [l, where(l)]; });
        check('careers sites: where the site itself says the country is Georgia, the role is there and not in the US state', g.every(x => x[1] === 'Georgia') && C.microsoftPlace('United States, Georgia, Atlanta') === 'Atlanta, Georgia, United States', JSON.stringify(g)); }
      check('careers sites, Microsoft: a place that has its country last already is kept as written ("Mexico City, México")', C.microsoftPlace('Mexico City, México') === 'Mexico City, México' && C.microsoftPlace('Mexico, Querétaro, Querétaro City') === 'Querétaro City, Querétaro, Mexico' && C.microsoftPlace('Hong Kong SAR, Hong Kong Island, Hong Kong') === 'Hong Kong SAR, Hong Kong Island, Hong Kong');
      places = ['India']; now = clock; }

    // the store: a role seen again on its careers site takes in what the new sighting adds
    check('careers sites, places: a second list adds a role\'s other place; "remote" takes the place of the same place without it, and is not lost again', C.joinPlaces('Munich, Germany', 'Cupertino, California, USA') === 'Munich, Germany; Cupertino, California, USA' && C.joinPlaces('Munich, Germany; Paris, France', 'Remote, Paris, France') === 'Munich, Germany; Remote, Paris, France' && C.joinPlaces('Remote, Paris, France', 'Paris, France') === 'Remote, Paris, France' && C.joinPlaces('Singapore', 'Singapore; Remote, Singapore') === 'Singapore; Remote, Singapore' && C.joinPlaces('', 'Remote, Poland') === 'Remote, Poland' && C.joinPlaces('Poland', '') === 'Poland');
    // a cursor from before there were countries: it was India's
    const was = { pass: 40, count: 192, fullAt: now - H, walk: null, ids: ['1'], seen: { 1: now }, shown: { india: [20, 230] } }; places = ['India', 'Germany']; const said3 = says('microsoft-careers', was);
    { const L = { pass: 2, lists: { Kenya: { at: now, shown: [2, 2], count: 2 } } }, a = C.careersNote('google-careers', L, ['Kenya']), b = C.careersNote('google-careers', { ...L, lists: { ...L.lists, remote: { at: now, shown: [20, 40], count: 40 } } }, ['Kenya']);
      check('careers sites, countries, Google: remote roles not read yet are named in the row, as on the other three sites', /Not read yet: remote anywhere\.$/.test(a) && /remote anywhere 20 of 40/.test(b) && !/Not read yet/.test(b), `${a} | ${b}`); }
    check('careers sites, countries: progress made before, when India was the only list, is India\'s now', /Read whole back to 60 days ago: India \(192 roles, \d+ Dec\)\. Not read yet: Germany, remote anywhere\. The countries take turns: [^.]+\.$/.test(said3) && was.lists.India.ids.length === 1 && was.seen[1] === now && was.pass === 40 && !('count' in was) && C.careersNote('linkedin', was, places) === '' && C.careersNote('google-careers', undefined, places) === '', said3);
    places = ['India']; }
  globalThis.fetch = real;

  // ---- an experimental careers site is closed while its switch is off, whoever asks
  { const { guardFetch } = await import('../src/netguard.mjs'); const went = []; let exp = {}; const lookup = async () => [{ address: '93.184.216.34' }];
    const f = guardFetch(async u => { went.push(String(u)); return /short\.example/.test(u) ? new Response(null, { status: 302, headers: { location: 'https://www.amazon.jobs/en/jobs/10600001/x' } }) : new Response('ok'); }, { lookup, closed: h => C.closedSite(h, exp) });
    const list = ['https://www.amazon.jobs/en/search.json', 'https://amazon.jobs/', 'https://account.amazon.jobs/jobs/1/apply', 'https://atoz.amazon/en-us/jobs/job/1', 'https://ATOZ.amazon./x', 'https://short.example/a']; const said = []; for (const u of list) said.push(await fails(f(u))); said.push(await fails(f(list[0], { redirect: 'manual' })));
    const ap1 = await fails(f('https://jobs.apple.com/en-in/details/200600001')); const first = went.join(); exp = { 'amazon-careers': 'yes' }; const yes = await fails(f(list[0])); exp = { 'amazon-careers': true }; const onNow = await fails(f(list[0])); exp = {}; await fails(f(list[0]));
    check('experimental careers sites: while the switch is off, no address of the site is asked, not even through a link that leads there; "on" must be exactly true', first === 'https://short.example/a' && said.every(t => t === 'Lookout does not open Amazon careers: it is an experimental source that is switched off.') && /switched off/.test(yes) && onNow === '' && went.length === 2 && ap1 === 'Lookout does not open Apple careers: it is an experimental source that is switched off.' && C.closedSite('jobs.apple.com', { 'apple-careers': true }) === '' && C.closedSite('jobs.apple.com', { 'amazon-careers': true }) !== '' && C.closedSite('www.apple.com', {}) === '' && C.closedSite('www.amazon.com', {}) === '' && C.closedSite('notamazon.jobs', {}) === '', JSON.stringify([went, said]));
  }

  // the same switch covers the company's other websites when a company's website is read (its contacts, its careers board)
  { const { guardFetch } = await import('../src/netguard.mjs'); const went = []; let exp = {}; const f = guardFetch(async u => { went.push(new URL(u).hostname); return /robotics/.test(u) ? new Response(null, { status: 302, headers: { location: 'https://www.amazon.com/robotics' } }) : new Response('ok'); }, { lookup: async () => [{ address: '93.184.216.34' }], closed: (h, how) => C.closedSite(h, exp, how) });
    const ask = async (list, how = { companySite: true }) => { went.length = 0; const said = []; for (const h of list) said.push(await fails(f(`https://${h}/contact`, how)) ? 'no' : 'yes'); return said.join(); };
    const theirs = ['amazon.com', 'www.amazon.com', 'aws.amazon.com', 'www.amazon.in', 'www.amazon.co.uk', 'www.amazon.de', 'www.amazon.com.au', 'www.aboutamazon.com', 'www.aboutamazon.in', 'www.amazon.science', 'aws.com', 'hiring.amazon', 'www.amazon.jobs', 'apple.com', 'www.apple.com', 'support.apple.com', 'developer.apple.com', 'www.apple.com.cn', 'jobs.apple.com'];
    const others = ['acme.s3.amazonaws.com', 's3.amazonaws.com', 'acme.s3-website.ap-south-1.amazonaws.com', 'd111.cloudfront.net', 'acme.awsapps.com', 'main.d1.amplifyapp.com', 'apps.apple.com', 'podcasts.apple.com', 'itunes.apple.com', 'testflight.apple.com', 'notamazon.com', 'amazon.com.acme.example', 'amazonconservation.org', 'pineapple.com', 'myapple.com', 'apple.com.acme.example', 'amazonaws.com'];
    const shut = await ask(theirs), open = await ask(others), hop = await ask(['robotics.example']), hopWent = went.join(); const own = await ask(['www.amazon.com', 'www.apple.com', 'www.amazon.jobs'], {});
    exp = { 'amazon-careers': true, 'apple-careers': true }; const on = await ask(theirs);
    check('Amazon and Apple switches: off, none of the company\'s own websites is read as a company\'s site, not even through another address that leads there', !/yes/.test(shut) && hop === 'no' && hopWent === 'robotics.example' && !/no/.test(on), JSON.stringify([shut, hop, hopWent, on]));
    check('Amazon and Apple switches: what others keep on their services, and names that only look alike, are read as before', !/no/.test(open), open);
    check('Amazon and Apple switches: a request that is not reading a company\'s website (a link of the person\'s own) is only kept from the careers site', own === 'yes,yes,no', own);
    const why = (x, e = {}) => C.closedCompany(x, e);
    check('Amazon and Apple switches: why a company\'s site is not read is said in words; a company that only shares the name is not theirs', why({ website: 'https://www.amazon.com' }) === 'Lookout does not read Amazon’s own websites for contacts while Amazon’s careers site is switched off.' && ['Amazon', 'Amazon.com', 'Amazon Web Services (AWS)', 'AWS', 'Amazon.com, Inc.'].every(name => /Amazon’s/.test(why({ name }))) && ['Apple', 'Apple Inc.'].every(name => /Apple’s/.test(why({ name }))) && ['Amazon Conservation', 'Applebee’s', 'Apple Tree Dental', 'Paws'].every(name => why({ name }) === '') && why({ name: 'Apple', website: 'https://apple-tree.example' }) === '' && why({ name: 'Amazon' }, { 'amazon-careers': true }) === '' && why({ name: 'Amazon' }, { 'apple-careers': true }) !== ''); }

  // ---- internships older than 60 days (R-4.1-22): the sites' own lists of them, beside a list that is not read to its end
  { const outside = globalThis.fetch; globalThis.fetch = async (url, o = {}) => { const u = String(url); asked.push({ u, ua: new Headers(o.headers).get('user-agent') || '' }); return answer(u); };
    const q = (u, k) => new URL(u).searchParams.get(k); const run = async (site, cur, more = {}) => { asked = []; const x = await site({ cursor: cur, places: ['Germany'], pause: 0, again: 0, gap: 0, wants: () => false, known: () => true, now: () => now, ...more }); now += 12 * MIN; return Object.assign(x, { at: asked.map(a => a.u) }); };
    let echo = true; const rows = Array.from({ length: 40 }, (_, i) => mRow(M0 + 9700 + i, `Engineer ${i}`, { places: ['Germany, Bavaria, Munich'], at: now - (i < 5 ? i : 70 + i) * D })), inRows = [mRow(M0 + 9790, 'Research Intern', { places: ['Germany, Bavaria, Munich'], at: now - 150 * D }), mRow(M0 + 9791, 'Logistics Technician', { places: ['Germany, Bavaria, Munich'], at: now - 90 * D })];
    answer = u => { const it = q(u, 'filter_seniority') === 'Intern', l = it && echo ? inRows : rows, s = Number(q(u, 'start')); return ok({ status: 200, data: { positions: l.slice(s, s + 10), count: l.length, appliedFilters: it && echo ? { seniority: ['Intern'] } : {} } }); };
    const mc = { lists: farRead() }; const got = []; for (let i = 0; i < 4; i++) got.push(await run(C.microsoftCareers, mc)); const g = got.find(x => /filter_seniority/.test(x.at[0]));
    places = ['Germany']; const w = says('microsoft-careers', mc);
    check('older internships, Microsoft: the internship filter is asked for once the country\'s list stopped at 60 days; what is one is left to the title, for the site files technicians there too', got[0].at.length === 1 && !/seniority/.test(got[0].at[0]) && !!g && q(g.at[0], 'location') === 'Germany' && g.find(p => /Research/.test(p.title))?.location === 'Munich, Bavaria, Germany' && g.every(p => !p.typeHint) && /Microsoft’s own list of internships is read whole beside it, however old they are: Germany \(2 roles, /.test(w), JSON.stringify([got.map(x => x.at), w]));
    echo = false; const mc2 = { lists: { ...farRead(), Germany: { at: now, fullAt: now, count: 40, cut: true } } }; let e = null; for (let i = 0; i < 4 && !e; i++) { const x = await run(C.microsoftCareers, mc2); if (/filter_seniority/.test(x.at[0])) e = x; }
    check('older internships, Microsoft: a filter the site no longer knows brings nothing in', !!e && e.length === 0 && e.openIds.length === 0 && mc2.lists['Germany:intern'].count === 0 && !/own list of internships/.test(says('microsoft-careers', mc2)));
    const whole = { lists: { ...farRead(), Germany: { at: now, fullAt: now, count: 5, cut: false } } }; rows.length = 5; let none = true; for (let i = 0; i < 4; i++) none &&= (await run(C.microsoftCareers, whole)).at.every(u => !/seniority/.test(u)); check('older internships: a list that is read to its end needs no other', none);
    let inHits = 129; answer = u => { const it = q(u, 'is_intern[]') === '1', n = it ? inHits : 12812, s = Number(q(u, 'offset')); return ok({ error: null, hits: n, jobs: Array.from({ length: Math.max(0, Math.min(100, n - s)) }, (_, i) => aRow(10960000 + (it ? 20000 : 0) + s + i, it ? `Software Development Engineer Intern ${s + i}` : `Engineer ${s + i}`, { date: it ? 'September 1, 2026' : 'December 20, 2026', places: [aPlace('Berlin', '', 'ONSITE', 'DEU')] })) }); };
    const cutAt = () => ({ lists: { ...farRead(), Germany: { at: now, fullAt: now, count: 12812, cut: true } } }); const az2 = cutAt(), a1 = await run(C.amazonCareers, az2), wa = says('amazon-careers', az2); inHits = 12812; const az3 = cutAt(), a2 = await run(C.amazonCareers, az3);
    check('older internships, Amazon: read whole where the country\'s list is longer than the site gives out; if the filter is not known there, nothing is taken for one', a1.at.filter(u => /is_intern/.test(u)).map(u => q(u, 'offset')).join() === '0,95' && a1.filter(p => /Intern/.test(p.title)).length === 129 && a1.at.every(u => q(u, 'normalized_country_code[]') === 'DEU') && /Germany \(129 roles, /.test(wa) && a2.at.filter(u => /is_intern/.test(u)).length === 1 && az3.lists['Germany:intern'].count === 0 && a2.length === 100, JSON.stringify([a1.at, a2.at, wa]));
    places = ['India'];

    // boards read a page at a time: their list is walked once a day, by titles
    const { fetchBoard, boardPrefix } = await import('../src/ats.mjs'); const list = Array.from({ length: 170 }, (_, i) => ({ Id: String(5000 + i), Title: i === 3 || i === 120 ? `Software Intern ${i}` : i === 121 ? 'Data Internship, Broken Page' : `Internal Auditor ${i}`, PostedDate: '2026-12-01', PrimaryLocation: 'Dallas, TX, United States' })); let slow = false;
    answer = u => { const id = u.match(/Id=%22(\d+)%22/)?.[1]; if (id) return id === '5121' ? no(500) : ok({ items: [{ Title: list.find(x => x.Id === id).Title, ExternalPostedStartDate: '2026-06-01T00:00:00+00:00', ExternalDescriptionStr: '<p>Python</p>' }] }); const off = Number(u.match(/offset=(\d+)/)[1]); return slow && off > 25 ? no(429) : ok({ items: [{ TotalJobsCount: 170, requisitionList: list.slice(off, off + 25) }] }); };
    const board = 'demo.fa.us2.oraclecloud.com/CX_1', link = id => `https://demo.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/job/${id}`; const cur = { next: 600, end: true }; const have = new Set(list.filter(x => /Auditor/.test(x.Title)).map(x => link(x.Id))); const poll = async () => { asked = []; const x = await fetchBoard({ provider: 'oracle', board, company: 'Demo', known: u => have.has(u), state: cur }); for (const p of x) have.add(p.url); return Object.assign(x, { lists: asked.filter(a => /offset=/.test(a.u)).length, details: asked.filter(a => /Id=%22/.test(a.u)).length }); };
    const b1 = await poll(), b2 = await poll(), b3 = await poll(), b4 = await poll();
    check('older internships, boards read a page at a time (Oracle, Workday): the whole list is walked over a few polls, and only the rows that are internships by their title have their page read', b1.map(p => p.title).join() === 'Software Intern 3' && !b1.walked && b1.lists === 7 && b2.map(p => p.title).join() === 'Software Intern 120' && b2.listed.join() === [link(5120), link(5121)].join() && b2.walked > 0 && b3.lists === 1 && !b3.listed.length && b4.lists === 1 && b1.concat(b2).every(p => p.postedAt.startsWith('2026-06-01')), JSON.stringify([b1.map(p => p.title), b1.lists, b2.map(p => p.title), b2.listed, b2.lists, b2.details, b3.lists]));
    cur.interns.at -= 2 * D; slow = true; const b5 = await poll(); slow = false; const at5 = cur.interns.next; const b6 = await poll();
    check('older internships, boards: a day later the list is walked again; a board that says "slow down" part-way goes on from there next time', b5.listed.join() === link(5003) && !b5.walked && at5 === 44 && !!b6.walked === false && b6.listed.join() === [link(5120), link(5121)].join(), JSON.stringify([b5.listed, at5, b6.listed, cur.interns]));
    answer = u => { const off = Number(new URL(u).searchParams.get('offset') || 0); const all = Array.from({ length: 230 }, (_, i) => ({ id: String(744000 + i), name: i === 215 ? 'Werkstudent Software (m/w/d)' : `Engineer ${i}`, company: { name: 'Demo' }, location: { city: 'Berlin', country: 'de' }, typeOfEmployment: { label: i === 215 ? 'Intern' : 'Full-time' }, releasedDate: '2026-06-01T10:00:00.000Z' })); return ok({ totalFound: 230, content: all.slice(off, off + 100) }); };
    const s1 = await fetchBoard({ provider: 'smartrecruiters', board: 'Demo', company: 'Demo', known: () => false, state: {} });
    check('older internships, SmartRecruiters: a list longer than the 100 Lookout reads is walked for its internships the same way', s1.length === 101 && s1.at(-1).title === 'Werkstudent Software (m/w/d)' && !s1.complete && s1.walked > 0 && s1.listed.length === 1 && boardPrefix('smartrecruiters', 'Demo') === 'https://jobs.smartrecruiters.com/Demo/' && link(5001).startsWith(boardPrefix('oracle', board)) && boardPrefix('lever', 'x') === '', JSON.stringify([s1.length, s1.listed]));
    globalThis.fetch = outside; }
  { const { recordNicheDays } = await import('../src/niches.mjs'); // ...and in the store
    const { dir: idir } = await makeData();
    try {
      const st = new Store(idir); await st.load(); const S = st.state; const ago = d => new Date(Date.now() - d * D).toISOString(), day = d => ago(d).slice(0, 10); const url = n => `https://boards.greenhouse.io/demo/jobs/${n}`;
      const take = (n, title, days, more = {}) => st.ingest({ source: 'ats', title, company: 'Demo Labs', url: url(n), location: 'Berlin, Germany', description: 'You will build software in Python with the platform team.', postedAt: ago(days), precision: 'minute', ...more });
      const old = take(1, 'Software Engineering Intern', 130), eng = take(2, 'Software Engineer', 130), li = take(3, 'Software Engineering Intern, Payments', 130, { source: 'linkedin', url: 'https://www.linkedin.com/jobs/view/4000000001' });
      check('older internships: one that went up 130 days ago is taken in from its employer\'s own list, with its real date; another kind of role, or a copy elsewhere, is not', old.isNew && old.job.type === 'Internship' && old.job.postedAt.slice(0, 10) === day(130) && old.job.listedAt === day(0) && !eng.job && !li.job);
      st.gone.add(canonicalUrl(url(4))); st.gone.add(canonicalUrl(url(5))); const back = take(4, 'Data Science Intern', 200), young = take(5, 'Backend Intern', 20);
      check('older internships: one dropped for its age before comes back while it is listed; a younger one dropped for another reason does not', back.isNew && !st.gone.has(canonicalUrl(url(4))) && !young.job);
      const id = old.job.id, has = x => !!st.byId.get(x); st.prune(); const stay = has(id) && has(back.job.id);
      old.job.listedAt = day(13); back.job.listedAt = day(0); st.prune(); const stay13 = has(id); old.job.listedAt = day(15); st.prune(); const go15 = has(id);
      check('older internships: kept while the employer\'s list showed it in the last 14 days, gone after', stay && stay13 && !go15 && has(back.job.id));
      for (const j of S.jobs) delete j.listedAt; back.job.listedAt = day(40); st.prune(); check('older internships: a computer that was off for a month drops none: the days count from the last read of any list', has(back.job.id));
      const again = take(4, 'Data Science Intern', 200); check('older internships: every read of the employer\'s list says it again', !again.isNew && back.job.listedAt === day(0));
      back.job.listedAt = day(3); st.sawLinks([canonicalUrl(url(4))]); const byLink = back.job.listedAt === day(0); back.job.listedAt = day(1); st.notListed('https://boards.greenhouse.io/demo/jobs/', Date.now()); const one = !!back.job.listedAt; back.job.listedAt = day(2); st.notListed('https://boards.greenhouse.io/other/', Date.now()); const other = !!back.job.listedAt; st.notListed('https://boards.greenhouse.io/demo/jobs/', Date.now()); const gone2 = !back.job.listedAt; st.prune();
      check('older internships: a board that answered "nothing new" still lists it; one read whole twice without it no longer does, and its age counts again', byLink && one && other && gone2 && !has(back.job.id));
      const e2 = take(6, 'Robotics Intern', 90), r1 = st.closeJob(e2.job, 'employer'), cp = take(7, 'Robotics Intern', 80, { source: 'linkedin', url: 'https://www.linkedin.com/jobs/view/4000000002' }), re = take(6, 'Robotics Intern', 90);
      check('older internships: taken down by the employer it goes, and copies of it stay out; listed again it is back, and is not called posted again', r1 === 'removed' && !cp.job && re.isNew && !re.job.repostOf);
      await st.save(); const st2 = new Store(idir); st.db?.close(); await st2.load(); check('older internships: the day it was last listed is saved', st2.byId.get(re.job.id)?.listedAt === day(0)); st2.db?.close();
      const nd = recordNicheDays([{ title: 'Quantum Intern', company: 'A', firstSeen: ago(0), postedAt: ago(130) }, { title: 'Quantum Engineer', company: 'B', firstSeen: ago(0), postedAt: ago(1) }], {}); check('older internships: one found months after it went up is not counted as that day\'s news in the niches', !JSON.stringify(nd).includes('intern') && JSON.stringify(nd).includes('quantum'), JSON.stringify(nd));
    } finally { removeDir(idir); }
  }

  // ---- roles their employer took down
  now = T0 + 10 * D; const gJob = (id, n, more = {}) => ({ id, url: C.googleUrl(n), urls: [C.googleUrl(n)], sources: [{ source: 'google-careers', url: C.googleUrl(n) }], firstSeen: new Date(T0).toISOString(), ...more });
  const jobs = [gJob('a', 700000001), gJob('b', 700000002), gJob('c', 700000003, { closedAt: new Date(T0).toISOString() }), gJob('d', 700000004, { firstSeen: new Date(now - H).toISOString() }), gJob('e', 700000005, { urls: [C.googleUrl(700000005), C.googleUrl(700000006)] }), { id: 'f', url: C.googleUrl(700000007), sources: [{ source: 'gh:somebody/list' }], firstSeen: new Date(T0).toISOString() }];
  const cur = { seen: { 700000001: now - 2 * D, 700000002: now - 3 * D } };
  check('careers sites, taken down: a role is looked at again when no list has shown it for a day, roles in the pipeline first, then the longest unseen; never one closed, new, or known only from another source', C.dueChecks(jobs, 'google-careers', cur, 9, { now, tracked: id => id === 'a' }).join() === '700000001,700000005,700000006,700000002' && C.dueChecks(jobs, 'google-careers', cur, 1, { now }).length === 1, C.dueChecks(jobs, 'google-careers', cur, 9, { now, tracked: id => id === 'a' }).join());
  const s1 = C.settleChecks(jobs, 'google-careers', cur, { openIds: ['700000001', '700000003'], goneIds: ['700000002', '700000005', '700000007'] }, now); const s2 = C.settleChecks(jobs, 'google-careers', cur, { goneIds: ['700000006'] }, now + H);
  check('careers sites, taken down: what a pass saw is given back, for the internships that stay while they are listed', s1.shown.map(j => j.id).join() === 'a,c');
  check('careers sites, taken down: a role closes when every number it has on the site is gone, one shown again reopens, and a role from another source is not touched', s1.close.map(j => j.id).join() === 'b' && s1.reopen.map(j => j.id).join() === 'c' && s2.close.map(j => j.id).join() === 'e', JSON.stringify([s1.close.map(j => j.id), s1.reopen.map(j => j.id), s2.close.map(j => j.id)]));
  C.settleChecks(jobs, 'google-careers', cur, {}, now + 70 * D); check('careers sites: what was seen is forgotten after the roles themselves are', !Object.keys(cur.seen).length && !Object.keys(cur.down).length);

  // ---- in the store: one role however it was found, and the employer's word on a closed one
  const { dir: cdir } = await makeData();
  try {
    const st = new Store(cdir); await st.load(); const S = st.state; const at = Date.now() - 5 * H; const take = (source, p) => st.ingest({ ...p, source });
    const role = C.googlePosting(gRow('700000801', 'Software Engineer, Payments', { at, level: 1 })); const first = take('google-careers', role);
    const viaList = take('gh:somebody/list', { title: 'Software Engineer, Payments', company: 'Google', url: `${C.googleUrl('700000801')}-software-engineer-payments?location=India`, location: 'Bengaluru, India', description: '', postedAt: new Date(at).toISOString(), precision: 'date' });
    const viaSite = take('linkedin', { title: 'Software Engineer, Payments', company: 'Google', url: 'https://www.linkedin.com/jobs/view/4400000901', location: 'Bengaluru, Karnataka, India', description: '', postedAt: new Date(at + H).toISOString(), precision: 'minute' });
    check('careers sites, one role: the same role from a community list (by its link) and from LinkedIn (by company, title and place) joins the employer\'s own', first.isNew && !viaList.isNew && viaList.job?.id === first.job.id && !viaSite.isNew && viaSite.job?.id === first.job.id && first.job.sources.length === 3 && first.job.url === C.googleUrl('700000801'), JSON.stringify([first.job.sources.map(s => s.source), first.job.url]));
    check('careers sites, one role: it is an entry-level role in India, with the text it was posted with', first.job.level === 'Entry' && first.job.country === 'India' && /other teams use/.test(first.job.description) && C.fromEmployer(first.job) && !C.fromEmployer({ sources: [{ source: 'linkedin' }] }), `${first.job.level} · ${first.job.country}`);
    st.closeJob(first.job, 'employer'); const back = take('linkedin', { title: 'Software Engineer, Payments', company: 'Google', url: 'https://www.linkedin.com/jobs/view/4400000902', location: 'Bengaluru, Karnataka, India', description: '', postedAt: new Date(at + H).toISOString(), precision: 'minute' }); const again = take('google-careers', role);
    check('careers sites, taken down: another site\'s copy stays out, and Google showing the role again brings it back', !back.job && back.closed === true && !!again.job && !again.job.closedAt, JSON.stringify([back, again.isNew]));
    const slow = take('microsoft-careers', { ...C.microsoftPosting(mRow(M0 + 901, 'Software Engineer II', { at })) }).job; const before = slow.remote; st.rereadText(slow, { text: `You will build cloud services with Python. ${'Every week brings something new to learn. '.repeat(9)}\n\nWork site: 0 days / week in-office – remote`, remote: true, location: 'Remote, Hyderabad, Telangana, India' });
    // Amazon's own category settles a role the rules are not sure of, when it is plainly other work (Computer science only)
    { const other = (id, title, job_category, text = 'Lead a team on every shift and keep the building safe.') => C.amazonPosting({ ...aRow(id, title), description: text, basic_qualifications: 'Work any shift', preferred_qualifications: '', job_category, posted_date: 'December 20, 2026' });
      const tk = p => take('amazon-careers', { ...p, postedAt: new Date(at).toISOString() }); const F = 'Fulfillment & Operations Management', kept = r => !!r.job;
      check('Amazon categories: only the ones that are plainly other work are marked; a mixed, unknown or missing one is not', other(10960001, 'Area Manager', F).otherWork === F && ['Administrative Support', 'Facilities, Maintenance, & Real Estate', 'Investigation & Loss Prevention', 'Corporate Operations', 'Operations, IT, & Support Engineering', 'A New Category', undefined].every(c => !('otherWork' in other(10960001, 'Area Manager', c))) && !('otherWork' in C.amazonPosting(aRow(10960001, 'x'))));
      const a = tk(other(10960001, 'Area Manager', F)), b = tk(other(10960002, 'Area Manager', 'Administrative Support')), c = tk(other(10960003, 'Software Development Engineer', F, 'You will write Java and Python services.'));
      check('Amazon categories: a role the rules are not sure of is left out for its category; one they call computing never is, and a mixed category leaves it in', !kept(a) && a.offScope === true && kept(b) && b.job.cs === null && kept(c) && c.job.cs === true, JSON.stringify([kept(a), b.job?.cs, c.job?.cs]));
      S.settings.scope = 'all'; const d = tk(other(10960004, 'Area Manager', F)), dIn = kept(d) && d.job.cs === null; const cu = { pass: 1, lists: { India: { count: 10, fullAt: Date.now() } }, seen: { 10960001: Date.now(), 10960004: Date.now() } }; S.settings.scope = 'computing'; st.applyScope(); const dOut = !st.byId.has(d.job.id) && st.byId.has(b.job.id);
      check('Amazon categories: with Every field chosen the role is kept; back at Computer science it leaves like any other field\'s', dIn && dOut, JSON.stringify([dIn, dOut]));
      const plain = other(10960005, 'Area Manager', undefined), was = tk(plain).job, own = tk(other(10960006, 'Shift Manager', undefined)).job; S.tracking[own.id] = { status: 'saved', at: new Date().toISOString() }; const again = tk({ ...plain, otherWork: F }); tk(other(10960006, 'Shift Manager', F));
      check('Amazon categories: a role stored before its category was read leaves at the next sighting; one in a pipeline stays', !!was && again.removedId === was.id && !st.byId.has(was.id) && st.byId.has(own.id) && kept(tk(other(10960006, 'Shift Manager', F))), JSON.stringify([!!was, again.removedId]));
      cu.seen[10960005] = Date.now() - 9 * D; const links = st.offScope.settledBy('amazon-careers'), rows = [...st.offScope.rows()], back = new (st.offScope.constructor)(rows).settledBy('amazon-careers');
      check('Amazon categories: the Sources page says how many are left out now, counting those the site showed lately; it is remembered after a restart', links.length === 3 && back.join() === links.join() && /^2 roles left out: Lookout was not sure they are computing work, and Amazon lists them under other work/.test(C.careersNote('amazon-careers', cu, ['India'], back)) && /^Read whole: India/.test(C.careersNote('amazon-careers', cu, ['India'], [])), JSON.stringify([links, C.careersNote('amazon-careers', cu, ['India'], back)]));
      delete S.tracking[own.id]; }
    { const { outcomeOf, personOf } = await import('../public/outcome.mjs'); const { placesOf } = await import('../src/posting.mjs');
      const near = l => C.microsoftPosting(mRow(M0 + 950, 'Cloud Engineer', { at, places: l })), away = C.microsoftPosting(mRow(M0 + 950, 'Cloud Engineer', { at, places: ['United States, Multiple Locations, Multiple Locations'] }), true);
      const j = take('microsoft-careers', near(['United States, Multiple Locations, Multiple Locations'])).job; const was = [j.location, j.remote]; take('microsoft-careers', away); const then = [j.location, j.remote, j.remoteBy]; take('microsoft-careers', near(['United States, Multiple Locations, Multiple Locations', 'Germany, Bavaria, Munich']));
      check('careers sites, places: a stored role learns it is remote, and its other places, from a later sighting; one that does not say so takes nothing away', was.join() === 'United States (multiple locations),false' && then.join() === 'Remote, United States (multiple locations),true,source' && j.location === 'Remote, United States (multiple locations); Munich, Bavaria, Germany' && j.remote === true, JSON.stringify([was, then, j.location]));
      const listed = take('gh:somebody/list', { title: 'Platform Engineer', company: 'Google', url: 'https://www.google.com/about/careers/applications/jobs/results/700900001', location: 'Warsaw, Poland', postedAt: new Date(at).toISOString(), precision: 'minute' }).job; const gFar = gRow('700900001', 'Platform Engineer', { places: ['Poland'], at, remote: 1 }); gFar[18] = [null, '<b>Remote location: Poland.</b>']; take('google-careers', C.googlePosting(gFar));
      check('careers sites, places: a role first found on a list takes the employer\'s word that it is remote, and from where', listed.location === 'Remote, Poland' && listed.remote === true && listed.sources.length === 2, JSON.stringify([listed.location, listed.remote]));
      const rule = (country, location) => { const o = outcomeOf({ id: 'x', title: 'Cloud Engineer', company: 'Google', cs: true, skills: [], remote: true, location }, { rd: 1, pl: placesOf({ location }) }, personOf({ country, skills: [] })); return JSON.stringify(o); };
      check('careers sites, remote: the place rule as it is decides: a role limited to Poland is set aside for someone in India, saying so, and open to someone in Poland', /Remote, but only from Poland/.test(rule('India', 'Remote, Poland')) && !/only from|Outside/.test(rule('Poland', 'Remote, Poland')) && !/only from|Outside/.test(rule('Germany', 'Remote, Poland; Munich, Bavaria, Germany')), rule('India', 'Remote, Poland').slice(0, 400)); }
    check('careers sites, Microsoft: a role whose text came later is read again, "remote" included, and keeps its place', before === false && slow.remote === true && slow.remoteBy === 'source' && slow.skills.some(s => s.name === 'Python') && slow.location === 'Remote, Hyderabad, Telangana, India', JSON.stringify([before, slow.remote, slow.skills, slow.location]));
    // Microsoft's own separate openings with one title in one city stay apart; a copy elsewhere, which has no number, joins one of them
    const twin = n => take('microsoft-careers', C.microsoftPosting(mRow(M0 + n, 'Cloud Network Engineer', { at }))); const t1 = twin(911), t2 = twin(912); const copy = take('linkedin', { title: 'Cloud Network Engineer', company: 'Microsoft', url: 'https://www.linkedin.com/jobs/view/4400000911', location: 'Hyderabad, Telangana, India', description: '', postedAt: new Date(at).toISOString(), precision: 'minute' });
    check('careers sites, one role: two openings with one title in one city but different numbers stay two; a copy from another site joins one of them', t1.isNew && t2.isNew && t1.job.id !== t2.job.id && !copy.isNew && [t1.job.id, t2.job.id].includes(copy.job?.id) && !twin(911).isNew);
    st.closeJob(t1.job, 'employer'); st.closeJob(t2.job, 'employer'); const t3 = twin(913);
    check('careers sites, taken down: a third opening of that name is new, and is not called a re-post of the ones taken down', t3.isNew && !t3.job.repostOf, JSON.stringify([t3.isNew, t3.job?.repostOf]));
    check('careers sites: a title of another profession is known before its text is asked for', st.skipsTitle('Staff Nurse') === true && st.skipsTitle('Software Engineer') === false);
    st.db?.close();
  } finally { fs.rmSync(cdir, { recursive: true, force: true }); }

  // ---- the whole app with a platform whose boards all have many new postings, as after days away: the others do not wait for it
  {
    const os = await import('node:os'); const path = await import('node:path'); const { dir } = await makeData(path.join(os.tmpdir(), `lookout-test-busy-${process.pid}`)); const log = path.join(dir, 'web.log'); fs.writeFileSync(log, '');
    const st = new Store(dir); await st.load(); const ago = h => new Date(Date.now() - h * 36e5).toISOString();
    for (const n of ['bigpush', ...Array.from({ length: 40 }, (_, i) => `calmriver${i}`)]) st.state.boards[`greenhouse:${n}`] = { key: `greenhouse:${n}`, provider: 'greenhouse', board: n, company: n, via: 'starter list', addedAt: ago(900), newCount: 0, polledOnce: true, errors: 0, cursor: { full: true }, lastPolled: ago(n === 'bigpush' ? 200 : 100) };
    st.dirty = true; await st.save(); st.db?.close();
    const sv = await startServer(dir, testPort(), { env: { LOOKOUT_OFFLINE: '', LOOKOUT_FAKE_WEB_LOG: log, LOOKOUT_FAKE_BUSY: '1' }, args: ['--import', new URL('./fake-web.mjs', import.meta.url).href] });
    try {
      const row = async () => (await api(sv.url, '/api/meta')).data.sources.find(s => s.id === 'ats'); let r = await row(); const t0 = Date.now(); while (!(r?.at && Date.parse(r.at) > t0 - 6e4 && r.polled) && Date.now() - t0 < 50e3) { await new Promise(z => setTimeout(z, 500)); r = await row(); }
      const asked = fs.readFileSync(log, 'utf8').split('\n').filter(l => /boards-api\.greenhouse\.io/.test(l)); const boards = new Set(asked.map(l => l.split('/')[5])).size;
      check('platforms, the running app: 41 boards that need over 500 requests do not hold up a round: it ends within 50 seconds, and the boards not reached keep their turn without being called failed', r?.ms > 0 && r.ms < 50e3 && r.polled >= 8 && boards >= 8 && boards < 41 && !r.error, JSON.stringify([r?.ms, r?.polled, boards, r?.error, asked.length]));
      const big = asked.filter(l => /\/bigpush\//.test(l)); check('...a board with 13 new postings is read whole in one request, one with 12 by posting', /content=true/.test(big[1]) /* (the reader of posting texts may ask for some later, on its own) */ && asked.filter(l => /\/calmriver0\/jobs\/\d+/.test(l)).length >= 12, JSON.stringify([big, asked.filter(l => /calmriver0\//.test(l)).length]));
    } finally { await sv.stop(); await removeDir(dir); }
  }

  // ---- the whole app, running as it does for a person but with the internet replaced (tests/fake-web.mjs): nothing at all
  // goes to an experimental careers site while its switch is off
  {
    const os = await import('node:os'); const path = await import('node:path');
    const { dir: wdir } = await makeData(path.join(os.tmpdir(), `lookout-test-web-${process.pid}`)); const log = path.join(wdir, 'web.log'); fs.writeFileSync(log, '');
    const SITES = [['amazon-careers', 'Amazon', /amazon\.jobs|atoz\.amazon|\/\/(www\.)?amazon\.(com|in|ai|io|co)\//i, ['https://www.amazon.jobs/en/jobs/10600005/x', 'https://atoz.amazon/en-us/jobs/job/10600006', 'https://bit.ly/abc'], 'https://www.amazon.jobs'],
      ['apple-careers', 'Apple', /jobs\.apple\.com|\/\/(www\.)?apple\.(com|ai|io|co)\//i, ['https://jobs.apple.com/en-in/details/200600005-1052/x', 'https://jobs.apple.com/en-us/details/200600006/x', 'https://tinyurl.com/abc'], 'https://jobs.apple.com']];
    const st = new Store(wdir); await st.load(); const S = st.state; const old = new Date(Date.now() - 5 * D).toISOString(); S.settings.discover = true; S.rootPass = 0;
    const ids = {}; for (const [key, company, , links, home] of SITES) { st.upsertCompany(company, { website: home }); ids[key] = links.map((url, i) => { const j = st.ingest({ source: i ? 'gh:somebody/list' : key, title: `Software Engineer ${'ABC'[i]}`, company, url, location: 'Bengaluru, India', description: '', postedAt: old, precision: 'minute' }).job; j.firstSeen = old; return j.id; }); S.tracking[ids[key][0]] = { status: 'saved', at: old }; }
    // the contact finder: Amazon's own site on file; an address that leads there; and a company whose site is on Amazon's service
    st.upsertCompany('Amazon Web Services', { website: 'https://www.amazon.com' }); st.upsertCompany('Hosted Elsewhere', { website: 'https://hosted-elsewhere.s3.amazonaws.com' });
    const con = {}; for (const company of ['Amazon Web Services', 'Amazon Robotics', 'Hosted Elsewhere']) con[company] = st.ingest({ source: 'gh:somebody/list', title: 'Data Engineer', company, url: `https://${company.toLowerCase().replace(/\W/g, '')}.example/jobs/1`, location: 'Bengaluru, India', description: 'Write to work@somebody.example', postedAt: old, precision: 'minute' }).job.id;
    // Greenhouse refuses (tests/fake-web.mjs) boards an older Lookout already took for broken; and lists whose file has been gone for a day
    const ago = h => new Date(Date.now() - h * 36e5).toISOString(); for (let i = 0; i < 30; i++) S.boards[`greenhouse:calmriver${i}`] = { key: `greenhouse:calmriver${i}`, provider: 'greenhouse', board: `calmriver${i}`, company: `Calmriver ${i}`, via: 'starter list', addedAt: ago(900), newCount: 0, polledOnce: true, errors: 5, lastError: 'HTTP 429', lastPolled: ago(1) };
    for (const [n, more] of [['found', {}], ['mine', { imported: true }]]) { (S.dynamicSources ||= []).push({ id: `gh:gone-${n}/list`, repo: `gone-${n}/list`, name: `gone-${n}/list`, url: `https://raw.githubusercontent.com/gone-${n}/list/main/listings.json`, home: `https://github.com/gone-${n}/list`, every: 300, stars: 9, rows: 50, validated: 2, ...more }); S.sourceStatus[`gh:gone-${n}/list`] = { cursor: {}, runs: 5, dataRuns: 1, unique: 1, fails: 4, goneSince: ago(25) }; }
    st.dirty = true; await st.save(); st.db?.close(); const temp = path.join(wdir, 'temp'); fs.mkdirSync(temp);
    const sv = await startServer(wdir, testPort(), { env: { LOOKOUT_OFFLINE: '', LOOKOUT_FAKE_WEB_LOG: log, LOOKOUT_EXIT_KEY: 'made-up-exit-key', TEMP: temp, TMP: temp, TMPDIR: temp }, args: ['--import', new URL('./fake-web.mjs', import.meta.url).href] });
    try {
      const wait = ms => new Promise(r => setTimeout(r, ms)); const lines = () => fs.readFileSync(log, 'utf8').split('\n').filter(Boolean); const to = re => lines().filter(l => re.test(l));
      for (const [key] of SITES) for (const id of ids[key]) { await api(sv.url, `/api/job/${id}`); await api(sv.url, `/api/contacts/${id}?refresh=1`); }
      const said = {}; for (const [company, id] of Object.entries(con)) said[company] = (await api(sv.url, `/api/contacts/${id}?refresh=1`)).data;
      check('contact finder: with the switch off, Amazon\'s own website is not read, the person is told why, and an address on the posting still shows', to(/\/\/www\.amazon\.com/).length === 0 && /^Lookout does not read Amazon’s own websites for contacts while Amazon’s careers site is switched off\.$/.test(said['Amazon Web Services'].closed) && said['Amazon Web Services'].emails.length === 1 && !said['Amazon Web Services'].pagesChecked.length, JSON.stringify([to(/amazon\.com/), said['Amazon Web Services'].closed]));
      check('contact finder: a company whose website is kept on Amazon\'s hosting is read as before', to(/hosted-elsewhere\.s3\.amazonaws\.com/).length >= 5 && !said['Hosted Elsewhere'].closed, JSON.stringify([to(/amazonaws/).length, said['Hosted Elsewhere'].closed]));
      await api(sv.url, '/api/scan', {}); await wait(26e3); // past every start-up task: the first pass, stored links, short links, texts
      for (const [key, company, re] of SITES) {
        const row = (await api(sv.url, '/api/meta')).data.sources.find(s => s.id === key); const before = to(re);
        check(`experimental careers sites, ${company}: with its switch off, the running app sends it nothing: not at start-up, on a full scan, for stored roles, a short link, contacts or texts`, before.length === 0 && lines().length > 20 && row?.off === true && row.experimental === true && to(/bit\.ly/).length > 0 && to(/tinyurl/).length > 0, JSON.stringify([before.slice(0, 5), lines().length, row?.off]));
        const refused = await api(sv.url, '/api/sources/toggle', { id: key, on: true });
        await api(sv.url, '/api/settings', { experimental: { [key]: true } }); for (let i = 0; i < 20 && !to(re).length; i++) await wait(500); const on = to(re).length;
        if (key === 'amazon-careers') { const again = (await api(sv.url, `/api/contacts/${con['Amazon Web Services']}`)).data; check('contact finder: once the switch is on, the site is read, without waiting for the week the last answer is kept', !again.closed && to(/\/\/www\.amazon\.com\/contact/).length > 0, JSON.stringify([again.closed, to(/www\.amazon\.com/).slice(0, 3)])); }
        await wait(1500); await api(sv.url, '/api/settings', { experimental: { [key]: false } }); await wait(500); const at = to(re).length; await api(sv.url, '/api/scan', {}); await wait(5e3);
        check(`experimental careers sites, ${company}: only its own switch lets it be read, at once; switched off again, nothing more is sent`, refused.status === 400 && /experimental source that is switched off/.test(refused.data.error || '') && on > 0 && to(re).length === at, JSON.stringify([refused.status, on, at, to(re).length]));
      }
      // the same run: a platform that refuses, lists that are gone
      { const ov = (await api(sv.url, '/api/discovery')).data; const row = (await api(sv.url, '/api/meta')).data.sources; const ats = row.find(s => s.id === 'ats');
        check('platforms, the running app: Greenhouse refused once is asked for nothing more by anything in Lookout, though 30 of its boards are due', to(/boards-api\.greenhouse\.io/).length === 1, String(to(/boards-api\.greenhouse\.io/).length));
        check('...Sources says so, in words', /Greenhouse asked Lookout to slow down: its boards are read again from \d\d:\d\d/.test(ats?.error || ''), ats?.error);
        const n = k => to(new RegExp(`gone-${k}/list/main`)).length; check('failing lists, the running app: one found on GitHub whose file has been gone for a day is dropped and said so; one the person imported is kept, and left longer each time', !row.some(s => s.id === 'gh:gone-found/list') && ov.log.some(l => l.kind === 'retired' && l.text === 'gone-found/list' && l.via === 'its file is no longer there') && row.some(s => s.id === 'gh:gone-mine/list') && n('found') === 1 && n('mine') >= 1 && /gone-mine\/list: HTTP 404 \(5 times in a row; next try in 80 minutes\)/.test(sv.log()), JSON.stringify([n('found'), n('mine')])); }
      // a backup's temporary copy, which holds every key, goes also when the download is broken off
      { const left = () => fs.readdirSync(temp).filter(f => /backup/.test(f)); const whole = Buffer.from(await (await fetch(sv.url + '/api/backup')).arrayBuffer()); const stop = new AbortController(); const r = await fetch(sv.url + '/api/backup', { signal: stop.signal }); stop.abort(); await r.body?.cancel().catch(() => { }); for (let i = 0; i < 20 && left().length; i++) await wait(250);
        check('backup: the file is a whole database, and its temporary copy is gone after a download and after one broken off', whole.subarray(0, 15).toString() === 'SQLite format 3' && r.status === 200 && !left().length, JSON.stringify([whole.length, left()])); }
      // closing, as the Lookout window asks for it: only with the key it was started with; everything is saved first
      { const ask = headers => fetch(sv.url + '/api/shutdown', { method: 'POST', headers: { origin: sv.url, 'content-type': 'application/json', ...headers } }).then(r => r.status, () => 0); const no = [await ask({}), await ask({ 'x-lookout-exit': '' }), await ask({ 'x-lookout-exit': 'made-up-exit-kez' })];
        const up = (await api(sv.url, '/api/meta')).status; await api(sv.url, '/api/filter-sets', { name: 'Made just before closing' }); const yes = await ask({ 'x-lookout-exit': 'made-up-exit-key' }); for (let i = 0; i < 60 && sv.proc.exitCode === null; i++) await wait(250);
        const open = fs.readdirSync(wdir).filter(f => f.endsWith('-wal')); // (looked for before this test opens the file itself)
        const { DatabaseSync } = await import('node:sqlite'); const d = new DatabaseSync(path.join(wdir, 'lookout.db'), { readOnly: true }); const file = d.prepare('SELECT v FROM kv').all().some(x => x.v.includes('Made just before closing')) || d.prepare('SELECT v FROM item').all().some(x => x.v.includes('Made just before closing')); const bad = d.prepare("SELECT v FROM item WHERE t = 'boards'").all().map(x => JSON.parse(x.v)).filter(b => b.provider === 'greenhouse' && b.errors); d.close();
        check('closing: refused without the key the window was given', no.join() === '403,403,403' && up === 200, no.join()); check('closing: with it, the scanner saves what changed a moment ago and ends by itself', yes === 200 && sv.proc.exitCode === 0 && file && /closing: the Lookout window was closed/.test(sv.log()) && !open.length, JSON.stringify([yes, sv.proc.exitCode, file, open]));
        check('platforms, the running app: no board was taken for broken, and those an older Lookout had marked so are free again', !bad.length && /boards: 30 boards/.test(sv.log()), JSON.stringify(bad.slice(0, 2))); }
    } finally { await sv.stop(); await removeDir(wdir); }
  }

  // ---- the background reader of texts reads Microsoft's too, at the pace its site accepts
  let clock = T0; const reads = []; const wait = SLOW_HOSTS[C.MICROSOFT_HOST].gap; const mk = i => ({ id: `m${i}`, title: 'Software Engineer', company: 'Microsoft', cs: true, type: 'Full-time', url: C.microsoftUrl(M0 + i), sources: [{ source: 'microsoft-careers', url: C.microsoftUrl(M0 + i) }], description: '', location: 'Hyderabad, Telangana, India', postedAt: new Date(T0 - i * H).toISOString() });
  const rd = new TextReader({ jobs: () => [mk(1), mk(2)], now: () => clock, get: async u => { reads.push(u); return JSON.parse(await mText(1).text()); }, apply: () => { } });
  const f1 = await rd.step(); clock += 21e3; const f2 = await rd.step(); clock += wait; const f3 = await rd.step();
  check('careers sites, Microsoft: texts are read in the background from the role\'s own address, three minutes apart instead of 20 seconds', textRoute(mk(1))?.api === C.microsoftApi(M0 + 1) && f1?.r === 'read' && f1.via === 'microsoft' && f2 === null && f3?.r === 'read' && wait === 3 * MIN && SLOW_HOSTS[C.MICROSOFT_HOST].rest === 10 * MIN && reads.length === 2, JSON.stringify([f1, f2, f3]));
  const src = id => JOB_SOURCES.find(s => s.id === id);
  check('careers sites: Amazon and Apple are experimental sources read every 30 minutes, and what they say is the employer\'s own word', src('amazon-careers')?.every === 1800 && src('amazon-careers').run === C.amazonCareers && src('apple-careers')?.every === 1800 && src('apple-careers').run === C.appleCareers && !!C.EXPERIMENTAL_CAREERS['apple-careers'] && C.EMPLOYER_SOURCES.has('apple-careers') && !!C.EXPERIMENTAL_CAREERS['amazon-careers'] && C.EMPLOYER_SOURCES.has('amazon-careers') && !C.EXPERIMENTAL_CAREERS['google-careers']);
  check('careers sites: Google\'s and Microsoft\'s are sources like the others, on from the start, read every 30 and every 10 minutes, and counted as the employer\'s own word', src('google-careers')?.every === 1800 && src('microsoft-careers')?.every === 600 && C.EMPLOYER_SOURCES.has('google-careers') && C.EMPLOYER_SOURCES.has('microsoft-careers') && C.EMPLOYER_SOURCES.has('ats') && /^https:\/\/www\.google\.com\/about\/careers/.test(src('google-careers').home));
}

// What was read from each posting is kept between starts (src/readings.mjs): the same answers as reading it again, and
// never an old answer.
{
  const { READ_FROM, readerFiles, roleMark } = await import('../src/readings.mjs'); const { deepAttributes, setVocab } = await import('../src/taxonomy.mjs'); const { readPosting, hasOwnText } = await import('../src/posting.mjs');
  const { default: path } = await import('node:path'); const { DatabaseSync } = await import('node:sqlite'); const { dir: rdir } = await makeData(); const file = path.join(rdir, 'readings.db');
  const inFile = () => { const d = new DatabaseSync(file, { readOnly: true }); const r = new Map(d.prepare('SELECT id, v FROM role').all().map(x => [x.id, x.v])); d.close(); return r; };
  const answers = j => { const x = structuredClone(j); return JSON.stringify([deepAttributes(x), readPosting(Object.assign(x, deepAttributes(x)))]); }; // read again, from nothing kept
  const shown = j => JSON.stringify([Object.fromEntries(Object.keys(deepAttributes(j)).map(k => [k, j[k]])), readPosting(j)]);
  const open = async () => { const s = new Store(rdir); const log0 = console.log; console.log = () => { }; try { await s.load(); } finally { console.log = log0; } return s; };
  const more = [{ title: 'Software Engineer Intern', description: 'You must be a U.S. citizen. 2+ years of Python. Graduating in 2027. We do not sponsor visas. Fluent German required. GPA of 3.5. ' + 'We build things together. '.repeat(20), location: 'Berlin, Germany; Remote', salary: '$40/hour', type: 'Internship' }, { title: 'Sales Engineer', description: '', location: '' }];
  try {
    const a = await open(); for (const [i, m] of more.entries()) a.ingest({ source: 'ats', company: `Readings ${i}`, url: `https://boards.greenhouse.io/readings/jobs/${880000 + i}`, postedAt: new Date().toISOString(), precision: 'minute', ...m });
    // 1. everything a reader looks at is in the mark, or is an answer that follows from it
    const seen = new Set(), facts = new Set(); const watch = j => new Proxy(j, { get: (t, k) => { if (typeof k === 'string') seen.add(k); return t[k]; }, ownKeys: t => { seen.add('every field'); return Reflect.ownKeys(t); } });
    let empty = 0; for (const j of a.state.jobs) { const x = structuredClone(j); const f = deepAttributes(watch(x)); for (const [k, v] of Object.entries(f)) { facts.add(k); if (v === undefined) empty++; } readPosting(watch(Object.assign(x, f))); }
    const missed = [...seen].filter(k => !READ_FROM.includes(k) && !facts.has(k));
    check('kept readings: every field of a role the readers look at is in its mark, so no change to a role goes unseen', !missed.length && !empty && seen.size > 12, missed.join(', ') || `${seen.size} fields`);
    const base = a.state.jobs.find(j => j.company === 'Readings 0'); const m0 = roleMark(base); const unseen = READ_FROM.filter(k => roleMark({ ...base, [k]: k === 'skills' ? [] : k === 'remote' ? !base.remote : `${base[k]}x` }) === m0);
    check('kept readings: a change to any one of those fields changes the mark', !unseen.length && roleMark({ ...base, notes: 'x', url: 'y' }) === m0, unseen.join(', '));
    check('kept readings: whether a posting has its own text is answered the same without reading it', a.state.jobs.every(j => hasOwnText(structuredClone(j)) === (readPosting(j).rd === 1)));
    // 2. a second start takes them from the file, with the same answers
    a.touch(); await a.save(); while (a.keepReadings(1000)); await a.close(); const n = a.state.jobs.length;
    check('kept readings: every stored role is written to data/readings.db', inFile().size === n, `${inFile().size} of ${n}`);
    const b = await open(); const bad = b.state.jobs.filter(j => shown(j) !== answers(j));
    check('kept readings: at the next start no posting is read again, and every answer is the one a new reading gives', b.readings.fresh.size === 0 && b.readings.due.size === 0 && b.state.jobs.length === n && !bad.length, `${b.readings.fresh.size} read again, ${bad.length} differ`);
    // 3. a role that changed is read again; one that left goes
    const j1 = b.state.jobs.find(j => j.company === 'Readings 0'), j2 = b.state.jobs.find(j => j.company === 'Readings 1'); const was = inFile().get(j1.id);
    j1.description = j1.description.replace('2+ years', '7+ years'); b.closeJob(j2); b.touch(); await b.save(); while (b.keepReadings(1000)); const f2 = inFile();
    check('kept readings: when a role\'s text changes its answers are written again, and a role that left the list leaves the file', f2.get(j1.id) !== was && /"yearsMin":7/.test(f2.get(j1.id)) && !f2.has(j2.id) && f2.size === n - 1); await b.close();
    // 4. changed while Lookout was closed (a restored backup, another version): only that role is read again
    { const d = new DatabaseSync(path.join(rdir, 'lookout.db')); const r = d.prepare("SELECT v FROM item WHERE t = 'jobs' AND id = ?").get(j1.id); d.prepare("UPDATE item SET v = ? WHERE t = 'jobs' AND id = ?").run(r.v.replace('7+ years', '4+ years'), j1.id); d.close(); }
    const c = await open(); check('kept readings: a role changed outside is read again at the start, and only that one', c.readings.fresh.size === 1 && c.byId.get(j1.id).yearsMin === 4 && c.state.jobs.every(j => shown(j) === answers(j)), `${c.readings.fresh.size} read again`);
    // 5. other word lists: nothing kept counts any more
    while (c.keepReadings(1000)); const before = inFile(); setVocab({ notComputing: ['software engineer intern'] }); c.relabel({ why: 'vocab', log: () => { } }); const none = inFile().size; while (c.keepReadings(1000));
    check('kept readings: new word lists empty the file, and every role is read with them', none === 0 && inFile().size === before.size && c.state.jobs.every(j => shown(j) === answers(j)), `${none}, ${inFile().size}`);
    await c.close(); setVocab({}); const e = await open(); check('kept readings: a start with other word lists than the file was written with reads every role again', e.readings.fresh.size === e.state.jobs.length && e.state.jobs.every(j => shown(j) === answers(j))); await e.close();
    // 6. a damaged or missing file costs a slower start, nothing else
    for (const x of ['-wal', '-shm']) fs.rmSync(file + x, { force: true }); fs.writeFileSync(file, 'not a database at all '.repeat(500)); const g = await open(); const read = g.readings?.fresh.size; while (g.keepReadings(1000)); const again = g.state.jobs.every(j => shown(j) === answers(j)); await g.close();
    check('kept readings: a damaged file is made again', read === g.state.jobs.length && again && inFile().size === g.state.jobs.length, String(read));
    // 7. what the readers are made of is followed by their imports, so a change to any of those files starts the file anew
    const made = readerFiles().map(f => path.basename(f)); check('kept readings: the version covers every file the readers use', ['taxonomy.mjs', 'posting.mjs', 'kind.mjs', 'enrich.mjs', 'skills.mjs', 'countries.mjs', 'outcome.mjs', 'filters.mjs', 'yours.mjs', 'languages.mjs', 'foreign.mjs', 'titles.mjs'].every(f => made.includes(f)), made.join(' '));
  } finally { setVocab({}); await removeDir(rdir); }
}

// Saving (src/db.mjs): only what changed is looked for and written, a few milliseconds at a time, and the file always ends
// up holding exactly what Lookout holds.
{
  const { default: path } = await import('node:path'); const { SavedSet } = await import('../src/db.mjs'); const { OffScope } = await import('../src/store.mjs'); const { DatabaseSync } = await import('node:sqlite'); const { dir: sdir } = await makeData(); const file = path.join(sdir, 'lookout.db');
  const look = (f = file) => { const d = new DatabaseSync(f, { readOnly: true }); const r = { kv: new Map(d.prepare('SELECT k, v FROM kv').all().map(x => [x.k, x.v])), item: new Map(d.prepare('SELECT t, id, v FROM item').all().map(x => [`${x.t}:${x.id}`, x.v])), member: new Set(d.prepare('SELECT s, k FROM member').all().map(x => `${x.s}|${x.k}`)) }; d.close(); return r; };
  const quiet = async f => { const log0 = console.log; console.log = () => { }; try { return await f(); } finally { console.log = log0; } };
  /** Does the file hold what this store holds, to the letter? Returns the first difference. */
  const differs = (st, f) => {
    const got = look(f); const S = st.state; const rows = new Map(); for (const j of S.jobs) rows.set(`jobs:${j.id}`, JSON.stringify(j)); for (const t of ['boards', 'companies', 'httpValidators', 'nicheDays', 'history', 'aiCache', 'reputation']) for (const [id, x] of Object.entries(S[t] || {})) rows.set(`${t}:${id}`, JSON.stringify(x));
    for (const [k, v] of rows) if (got.item.get(k) !== v) return `${k}: ${String(got.item.get(k)).slice(0, 80)}`; for (const k of got.item.keys()) if (!rows.has(k)) return `${k} is still in the file`;
    for (const [k, v] of Object.entries(S)) if (v !== undefined && !Object.hasOwn({ jobs: 1, boards: 1, companies: 1, httpValidators: 1, nicheDays: 1, history: 1, aiCache: 1, reputation: 1, fitVerdicts: 1 }, k) && got.kv.get(k) !== JSON.stringify(v)) return `kv ${k}`;
    const m = new Set([...[...st.gone].map(k => `gone|${k}`), ...[...st.offScope.rows()].map(k => `offScope|${k}`)]); for (const k of m) if (!got.member.has(k)) return `${k} is missing`; for (const k of got.member) if (!m.has(k)) return `${k} is still there`; return '';
  };
  let seed = 11; const r = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  try {
    // the two lists of links, against a plain copy, through many random changes
    { const a = new SavedSet(['a', 'b', 'c']), f = new Set(['a', 'b', 'c']); let wrong = 0; const put = (c, set) => { if (c.whole) set.clear(); for (const k of c.del) set.delete(k); for (const k of c.put) set.add(k); };
      const o = new OffScope(['x', 'y\u0001Nurse\u0001Clinic']), of = new Set(['x', 'y\u0001Nurse\u0001Clinic']);
      for (let i = 0; i < 3000; i++) { const k = `k${r(60)}`; const w = r(100); if (w < 50) { a.add(k); o.add(k, r(3) ? `Title ${r(3)}` : '', r(2) ? 'Co' : '', r(4) ? '' : 'amazon-careers'); } else if (w < 90) { a.delete(k); o.delete(k); } else if (w < 93) { a.trim(r(40)); o.trim(r(40)); } else if (w < 94) { a.clear(); o.clear(); } else { put(a.changes(), f); put(o.changes(), of); if ([...a].sort().join() !== [...f].sort().join() || [...o.rows()].sort().join() !== [...of].sort().join()) wrong++; } }
      check('saving: the lists of links note exactly what changed, through 3,000 random changes', wrong === 0, `${wrong} wrong`);
      const t = new SavedSet(['1', '2', '3', '4']); t.trim(2); check('saving: trimming a list keeps the newest', [...t].join() === '3,4' && t.changes().del.join() === '1,2'); }
    const st = await quiet(async () => { const s = new Store(sdir); await s.load(); return s; }); const S = st.state; st.touch(); await st.save();
    // (answers worked out again at every start are not compared, so an older file may hold them as they were: only those)
    const AGAIN = ['csWhy', 'yearsSure', 'yearsQuote', 'yearsByDegree', 'yearsImplied']; const f0 = look(); const other = S.jobs.flatMap(j => { const a = JSON.parse(f0.item.get(`jobs:${j.id}`)), b = JSON.parse(JSON.stringify(j)); return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])); });
    check('saving: after a start and a save the file holds what Lookout holds, but for answers that every start works out again', other.every(k => AGAIN.includes(k)), [...new Set(other)].join(', '));
    for (const w of Object.values(st.db.written)) for (const b of w.m.values()) b.length = 1; st.touch(); await st.save(); check('saving: written in full, the file holds it to the letter', !differs(st), differs(st));
    const count = async () => { st.touch(); return st.db.save({ ...S, closedRoles: [...st.closed.values()] }, { gone: st.gone, offScope: st.offScope }); };
    check('saving: with nothing changed nothing is written', await count() === 0);
    // any one change is seen and written, and only that
    const j = S.jobs.find(x => (x.description || '').length > 200 && x.skills?.length > 1); const missed = [];
    const changes = { title: x => { x.title += '!'; }, 'one letter in the middle of the text': x => { const d = x.description, i = Math.floor(d.length / 2) + 1; x.description = `${d.slice(0, i)}${d[i] === 'q' ? 'z' : 'q'}${d.slice(i + 1)}`; }, 'a skill for another': x => { x.skills[0] = { ...x.skills[0], name: 'Another skill' }; }, 'a source': x => { x.sources.push({ source: 'gh:somebody/list', url: 'https://x.example/1' }); }, closed: x => { x.closedAt = '2026-01-01T00:00:00.000Z'; }, reopened: x => { delete x.closedAt; }, 'why it may not be real': x => { x.doubt = { level: 'some', reasons: ['one'] }; }, 'a reason': x => { x.doubt.reasons.push('two'); }, pay: x => { x.pay = { min: 1, max: 2 }; }, 'last listed': x => { x.listedAt = '2026-01-02'; }, 'a requirement': x => { (x.requirements ||= []).push('Python'); }, 'a note on its text': x => { x.textFetch = { r: 'failed', n: 1 }; } };
    for (const [name, f] of Object.entries(changes)) { f(j); if (await count() !== 1 || differs(st)) missed.push(name); }
    { const b = Object.values(S.boards)[0] || (S.boards['ashby:made-up'] = { provider: 'ashby', board: 'made-up', company: 'Made-up' }); await count(); b.lastPolled = 12345; if (await count() !== 1) missed.push('board'); const c = Object.values(S.companies)[0]; c.contacts = { emails: [{ email: 'jobs@made-up.example' }] }; if (await count() !== 1) missed.push('company'); c.contacts.emails[0].email = 'work@made-up.example'; if (await count() !== 1) missed.push('inside a company'); S.settings.madeUp = { a: [1, { b: 2 }] }; if (await count() !== 1) missed.push('setting'); S.settings.madeUp.a[1].b = 3; if (await count() !== 1) missed.push('inside a setting'); delete S.settings.madeUp; if (await count() !== 1) missed.push('a setting gone'); }
    check('saving: every kind of change is seen, also one letter in the middle of a long text, and only that row is written', !missed.length && !differs(st), missed.join(', ') || differs(st));
    // changed, added and removed while a save is under way: nothing is lost
    { const many = Array.from({ length: 3000 }, (_, i) => ({ ...structuredClone(j), id: `made-up-${i}`, url: `https://made-up.example/${i}`, urls: [] })); S.jobs.push(...many); st.touch(); let turns = 0; const beat = setInterval(() => { turns++; const x = S.jobs[r(S.jobs.length)]; x.title = `Title ${turns}`; if (turns % 3 === 0) { S.jobs = S.jobs.filter(y => y !== many[turns]); st.gone.add(`gone.example/${turns}`); } st.touch(); }, 1); await st.save(); clearInterval(beat); const midway = turns; await st.save();
      check('saving: a long save lets other work through, and what changes meanwhile is in the file after the next one', midway > 2 && !differs(st), `${midway} changes during it; ${differs(st)}`);
      const [, back] = await Promise.all([st.save(), st.backup(path.join(sdir, 'copy.db'))]); S.jobs[0].title = 'Changed again'; st.touch(); await Promise.all([st.save(), st.backup(path.join(sdir, 'copy.db'))]); check('saving: a backup asked for during a save waits for it and is whole', !!back && !differs(st, path.join(sdir, 'copy.db')), differs(st, path.join(sdir, 'copy.db')));
      S.jobs = S.jobs.filter(x => !many.includes(x)); st.touch(); }
    // a save that fails half way leaves the file as it was, and the next one makes up for all of it
    { const before = look(); const put = st.db.q.itemPut, run = put.run; const gone = S.jobs.pop(); for (const x of S.jobs.slice(0, 20)) x.title += ' (new)'; st.gone.add('gone.example/fail'); st.offScope.add('off.example/fail', 'Nurse', 'Clinic'); let n = 0; put.run = function (...a) { if (++n > 5) throw new Error('disk full'); return run.apply(this, a); }; let said = ''; try { await st.save(); } catch (e) { said = e.message; } delete put.run; const after = look();
      check('saving: a save that fails half way changes nothing in the file', said === 'disk full' && after.item.size === before.item.size && [...before.item].every(([k, v]) => after.item.get(k) === v) && !after.member.has('gone|gone.example/fail'), said);
      await st.save(); check('saving: ...and the next one writes all of it, also what had been removed', st.dirty === false && !differs(st) && !look().item.has(`jobs:${gone.id}`), differs(st)); }
    await st.close(); const again = await quiet(async () => { const s = new Store(sdir); await s.load(); return s; }); again.touch(); await again.save(); check('saving: a restart finds it all', !differs(again) && again.state.jobs.length === S.jobs.length && again.gone.has('gone.example/fail') && again.offScope.has('off.example/fail'), differs(again)); await again.close();
  } finally { await removeDir(sdir); }
}

// Plain search instead of a pattern per company, and tests made once for many roles.
{
  const { companyIn } = await import('../public/skills.mjs'); const { matcher, companyKey, setCompanyAliases, companyAliases } = await import('../public/filters.mjs');
  const ends = '(?![a-z0-9\\u00c0-\\u024f])', pattern = c => { const s = `(?:^|[^a-z0-9\\u00c0-\\u024f])${c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${ends}`; return { test: l => new RegExp(s, 'i').test(l), out: l => l.replace(new RegExp(s, 'gi'), ' ') }; };
  const bits = ['Acme', 'acme', 'ACME', ' ', '.', 'A&', 'a&', '\u00df', '\u1e9e', '\u0131', 'i', 'I', '\u0130', '\u017f', 's', 'S', '\u00e9', '\u00c9', '\u0253', '\u0181', '\u00b5', '\u212a', 'k', '\u{10428}', '\u{10400}', '\u{1f600}', '\ufb01', '\u0149', '-', '1', '\u01c6', '\u01c5', '\u03a3', '\u03c2', '\n', 'x']; let seed = 7; const r = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n; const word = n => Array.from({ length: 1 + r(n) }, () => bits[r(bits.length)]).join('');
  let wrong = '', found = 0; for (let i = 0; i < 4000 && !wrong; i++) { const name = word(3); const co = companyIn(name); if (!co) continue; const kept = name.replace(/\b(inc|llc|ltd|limited|corp|corporation|co|gmbh|labs?|technologies|technology|ai|plc|pvt|sa|ag|bv|group|holdings)\b\.?/gi, ' ').replace(/[^\p{L}\p{N}&.+ -]/gu, ' ').replace(/\s+/g, ' ').trim(); const p = pattern(kept); for (let k = 0; k < 3; k++) { const l = word(5) + (r(2) ? ' ' : '') + name + (r(2) ? name.toUpperCase() : ' ') + word(3) + (r(2) ? name.toLowerCase() : name); if (p.test(l)) found++; if (co.test(l) !== p.test(l) || co.out(l) !== p.out(l)) wrong = JSON.stringify([name, l]); } }
  check('a company\'s name is found in a line by plain search exactly as a pattern would find it, also with odd letters', !wrong && found > 500, wrong || `${found} found`);
  // For you and the counts ask this of every stored role itself, without making the window's view of it first
  const seen = new Set(); const watch = new Proxy({ id: 'a', company: 'Made-up', url: 'x' }, { get: (t, k) => { if (typeof k === 'string') seen.add(k); return t[k]; } }); for (const f of [{}, { showDoubtful: true }]) matcher(f, { tracking: {}, blocked: new Set(['other']), mentions: () => false })(watch);
  check('with no filter set, only fields a stored role has are looked at', [...seen].every(k => ['id', 'company', 'closedAt', 'doubt', 'middleman'].includes(k)) && seen.size >= 4, [...seen].join(', '));
  const had = companyAliases(); const k0 = companyKey('Bramble Labs'); setCompanyAliases({ bramblelabs: 'bramble' }); const k1 = companyKey('Bramble Labs'); setCompanyAliases(had); check('a company\'s key follows a new proof that two names are one company', k0 === 'bramblelabs' && k1 === 'bramble' && companyKey('Bramble Labs') === 'bramblelabs' && companyKey(null) === '' && companyKey(undefined) === '');
}

// The room for early-career roles is full: an old internship that was cut to make room does not come in again, as new, at
// every read of its employer's board. It comes back when there is room, or when it is newer than the oldest one kept.
{
  const { dir: edir } = await makeData(); const { Store: St } = await import('../src/store.mjs'); const log0 = console.log; console.log = () => { }; const st = new St(edir); await st.load(); console.log = log0;
  try {
    const day = n => new Date(Date.now() - n * 864e5).toISOString(), today = day(0).slice(0, 10); const was = new Set(st.state.jobs.map(j => j.id));
    const intern = (i, age) => ({ id: `early-${i}`, title: 'Software Engineering Intern', company: `Early ${i}`, url: `https://early.example/${i}`, urls: [`https://early.example/${i}`], location: 'Remote', country: 'Unknown', type: 'Internship', level: 'Intern', field: 'Computing', specialty: 'Software Engineering', cs: true, skills: [], requirements: [], emails: [], description: '', postedAt: day(age), precision: 'date', firstSeen: day(1), lastSeen: day(0), listedAt: today, sources: [{ source: 'ats', url: `https://early.example/${i}` }] });
    for (let i = 0; i < 20000; i++) { const j = intern(i, 1 + i / 1000); st.state.jobs.push(j); st.byId.set(j.id, j); }
    const raw = (i, age) => ({ source: 'ats', title: `Data Science Intern ${i}`, company: `Harborlight ${i}`, url: `https://boards.greenhouse.io/harborlight${i}/jobs/${i}`, location: 'Remote', description: 'Python and SQL for our data science internship.', type: 'Internship', postedAt: day(age), precision: 'date' });
    const take = (i, age) => st.ingest(raw(i, age), { employer: true }); const first = [take(1, 90), take(2, 100), take(3, 110)].map(r => r.isNew); st.prune(); const cut = [1, 2, 3].every(i => !st.state.jobs.some(j => j.company === `Harborlight ${i}`));
    let again = 0; for (let n = 0; n < 5; n++) { for (const [i, age] of [[1, 90], [2, 100], [3, 110]]) if (take(i, age).isNew) again++; st.prune(); }
    check('early-career room full: an old internship cut to make room is not taken in as new at every read', first.every(Boolean) && cut && again === 0, JSON.stringify({ first, cut, again }));
    { const nums = st.state.jobs.filter(j => /^early-\d+$/.test(j.id)).map(j => Number(j.id.slice(6))).sort((x, y) => x - y); check('early-career room full: 20,000 are kept (and those in a pipeline), and they are the newest', st.state.jobs.filter(j => !st.tracked(j.id)).filter(j => j.type === 'Internship' || j.type === 'Apprenticeship' || j.level === 'Intern' || j.level === 'Entry').length === 20000 && nums.every((n, i) => n === i), `${nums.length} of the made-up ones`); }
    // two leave: the first two read again come back, and the next read keeps it at that
    for (const id of ['early-5', 'early-6']) { const j = st.byId.get(id); st.state.jobs = st.state.jobs.filter(x => x !== j); st.byId.delete(id); } st.prune();
    const back = [[3, 110], [2, 100], [1, 90]].map(([i, age]) => take(i, age).isNew); st.prune(); const then = []; for (let n = 0; n < 4; n++) { for (const [i, age] of [[3, 110], [2, 100], [1, 90]]) if (take(i, age).isNew) then.push(i); st.prune(); } const have = [1, 2, 3].filter(i => st.state.jobs.some(j => j.company === `Harborlight ${i}`));
    check('early-career room: when two leave, two come back, and it settles on the newest', back.filter(Boolean).length === 2 && then.length <= 1 && have.join() === '1,2', JSON.stringify({ back, then, have }));
    check('early-career room full: a new internship still comes in', take(4, 2).isNew === true); st.prune(); check('...and stays, in the place of the oldest', st.state.jobs.some(j => j.company === 'Harborlight 4') && !st.state.jobs.some(j => j.company === 'Harborlight 2'));
  } finally { st.db?.close(); await removeDir(edir); }
}

// One pace and one rest per careers platform (src/hosts.mjs): "too many requests" is about this computer, not about the
// board that happened to be asked, so nothing asks that platform again until its rest is over, and then one goes first.
{
  const { Hosts, RestingError, retryAfterMs, FIRST_REST, LONGEST_REST, PLATFORM_HOSTS, MOST_SLOW, EASE_AFTER } = await import('../src/hosts.mjs'); const { boardHost } = await import('../src/ats.mjs');
  const GH = 'boards-api.greenhouse.io', gap = PLATFORM_HOSTS[GH]; let t = 1e12; const waits = []; const said = [];
  const H = new Hosts({ now: () => t, wait: async ms => { waits.push(ms); }, log: m => said.push(m) }); const tryTurn = async h => { try { await H.turn(h); return true; } catch (e) { return e; } };
  for (let i = 0; i < 4; i++) await H.turn(GH);
  check('platforms: requests to one platform leave one gap apart, and another host is not held up by it', waits.join() === [gap, 2 * gap, 3 * gap].join() && (await H.turn('jobs.example'), await H.turn('api.lever.co'), waits.length === 3), waits.join());
  H.answered(GH, 429); const r1 = await tryTurn(GH); const until1 = H.restUntil(GH);
  check('platforms: after a refusal nothing is sent to it: a request fails at once, says until when, and names no board', r1 instanceof RestingError && r1.resting === t + FIRST_REST && until1 === t + FIRST_REST && (await tryTurn('api.ashbyhq.com')) === true && said.length === 1, String(r1));
  H.answered(GH, 429); H.answered(GH, 200); check('platforms: answers to requests already on their way change nothing: several refusals at once are one, and a late good answer does not end the rest', H.restUntil(GH) === until1 && said.length === 1);
  t += FIRST_REST + 1; const first = await tryTurn(GH), second = await tryTurn(GH);
  check('platforms: when the rest is over one request goes first, and the others wait for its answer', first === true && second instanceof RestingError);
  H.answered(GH, 429); check('platforms: refused again, the rest is twice as long', H.restUntil(GH) === t + 2 * FIRST_REST);
  t += 2 * FIRST_REST + 1; await H.turn(GH); H.answered(GH, 200); check('platforms: once that first one is answered, all go on as before', H.restUntil(GH) === 0 && (await tryTurn(GH)) === true && (await tryTurn(GH)) === true);
  for (let i = 0; i < 12; i++) { H.answered(GH, 429); t = H.restUntil(GH) + 1; await H.turn(GH); } H.answered(GH, 429); check('platforms: never longer than an hour, whatever happens', H.restUntil(GH) === t + LONGEST_REST);
  t = H.restUntil(GH) + 1; await H.turn(GH); H.unanswered(GH); check('platforms: a request that got no answer at all lets the next one try', (await tryTurn(GH)) === true);
  const H2 = new Hosts({ now: () => t, wait: async () => { } }); H2.answered(GH, 429, '600'); check('platforms: the time it asks for itself (Retry-After, in seconds or as a date) is kept to', H2.restUntil(GH) === t + 600e3 && retryAfterMs(new Date(t + 9e5).toUTCString(), t) > 89e4 && retryAfterMs('soon') === 0 && retryAfterMs(undefined) === 0 && retryAfterMs('-5') === 0);
  H2.answered('jobs.example', 429); check('platforms: a company\'s own site that refuses is no platform: nothing rests', H2.restUntil('jobs.example') === 0);
  check('platforms: every platform whose boards share one address is known by it', ['greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters'].every(p => Object.hasOwn(PLATFORM_HOSTS, boardHost(p))) && ['recruitee', 'workday', 'oracle', 'yc', 'wellfound'].every(p => boardHost(p) === ''));
  { const H4 = new Hosts({ now: () => t, wait: async () => { } }); const g = []; for (let i = 0; i < 6; i++) { H4.answered(GH, 429); g.push(H4.gap(GH) / gap); t = H4.restUntil(GH) + 1; await H4.turn(GH); H4.answered(GH, 200); } t += EASE_AFTER; H4.answered(GH, 200); H4.answered(GH, 200); const eased = H4.gap(GH) / gap; for (let i = 0; i < 9; i++) { t += EASE_AFTER; H4.answered(GH, 200); }
    check('platforms: each refusal halves the pace, and each hour without one brings it back a step', g.join() === '2,4,8,16,16,16' && MOST_SLOW === 16 && eased === 8 && H4.gap(GH) === gap && H4.gap('jobs.example') === 0, `${g.join()} ${eased}`); }
  // refused while waiting for its turn
  { let go; const H3 = new Hosts({ now: () => t, wait: () => new Promise(r => { go = r; }) }); await H3.turn(GH); const waiting = H3.turn(GH).then(() => 'sent', e => e); H3.answered(GH, 429); go(); check('platforms: a request still waiting for its turn when the platform refuses is not sent', (await waiting) instanceof RestingError); }
  // through the real request function, with the internet replaced
  { const { getText } = await import('../src/util.mjs'); const { hosts } = await import('../src/hosts.mjs'); const { TextReader } = await import('../src/fulltext.mjs'); const real = globalThis.fetch; let asked = 0; let status = 429;
    globalThis.fetch = async () => { asked++; return new Response('{}', { status, headers: status === 429 ? { 'retry-after': '900' } : {} }); };
    try {
      const ask = () => getText('https://apply.workable.com/api/v1/widget/accounts/made-up', { conditional: false }).then(() => 'ok', e => e);
      const a = await ask(), b = await ask(), c = await ask();
      check('platforms: the boards\' and the texts\' request function keeps to it: one refusal, and the next requests are not sent', a.status === 429 && !!b.resting && !!c.resting && asked === 1 && hosts.restUntil('apply.workable.com') > Date.now() + 14 * 60e3, JSON.stringify([asked, a.message, b.message]));
      // a posting's text on a resting platform: the role keeps its turn, with nothing noted against it
      let clock = Date.now(); let rest = 0; const job = { id: 'rest-1', title: 'Software Engineer', company: 'Made-up', cs: true, type: 'Full-time', url: 'https://jobs.smartrecruiters.com/made-up/1000001', sources: [{ source: 'gh:x/y', url: 'https://jobs.smartrecruiters.com/made-up/1000001' }], description: '', location: 'Pune, India', postedAt: new Date(clock - 864e5).toISOString() };
      const rd = new TextReader({ jobs: () => [job], now: () => clock, restUntil: () => (rest > clock ? rest : 0), get: async () => { rest = clock + 6e4; throw Object.assign(new Error('HTTP 429'), { status: 429 }); }, apply: () => { } });
      const s1 = await rd.step(); clock += 30e3; const s2 = await rd.step(); clock += 31e3; rd.d.get = async () => { throw Object.assign(new Error('HTTP 404'), { status: 404 }); }; const s3 = await rd.step();
      check('platforms: a posting whose platform refuses keeps its place in the queue, is not asked during the rest, and is read after it', s1?.r === 'later' && s2 === null && s3?.id === 'rest-1' && s3.r === 'gone' && job.textFetch.n === 1, JSON.stringify([s1, s2, s3]));
    } finally { globalThis.fetch = real; } }
}

// Lists and feeds that cannot be read: asked less and less, and a list whose file is gone is dropped (src/discovery.mjs).
{
  const { afterFailure, afterSuccess, isGone, listQueries, MOST_WAIT, MOST_WAIT_LIST } = await import('../src/discovery.mjs'); const H = 36e5, five = 300e3; const e404 = Object.assign(new Error('HTTP 404'), { status: 404 }), e500 = Object.assign(new Error('HTTP 500'), { status: 500 }); let now = Date.parse('2026-12-28T00:00:00Z');
  const st = {}; const w = []; for (let i = 0; i < 9; i++) w.push(afterFailure(st, e404, five, MOST_WAIT_LIST, now) / 6e4);
  check('failing lists: each failure in a row doubles the wait, up to six hours', w.join() === '5,10,20,40,80,160,320,360,360', w.join());
  check('failing lists: gone for good only after a whole day of "not there"', !isGone(st, now + 23 * H) && isGone(st, now + 24 * H) && !isGone({ fails: 2, goneSince: new Date(now).toISOString() }, now + 99 * H));
  afterFailure(st, e500, five, MOST_WAIT_LIST, now + H); check('failing lists: another kind of failure in between starts that day again', !isGone(st, now + 48 * H)); afterFailure(st, e404, five, MOST_WAIT_LIST, now + 2 * H); check('...counted from the next "not there"', !isGone(st, now + 25 * H) && isGone(st, now + 26 * H));
  afterSuccess(st); check('failing lists: once read, nothing of it is left', !('fails' in st) && !('goneSince' in st) && !isGone(st, now + 99 * H));
  const own = {}; let last = 0; for (let i = 0; i < 9; i++) last = afterFailure(own, e500, five, MOST_WAIT, now); check('failing sources: Lookout\'s own are never left longer than an hour, nor asked more often than usual', last === H && afterFailure({ fails: 3 }, e500, 6 * H, MOST_WAIT, now) === 6 * H);
  const off = {}; check('failing lists: no answer at all (this computer offline or asleep) counts for nothing', afterFailure(off, new TypeError('fetch failed'), five, MOST_WAIT_LIST, now) === five && !off.fails && !off.goneSince);
  const q = listQueries(2026), q2 = listQueries(2031); check('finding lists: the searches name this year and the next, whatever the year', ['internships 2026', 'internships 2027', 'new grad 2026', 'new grad 2027'].every(x => q.some(y => y.startsWith(x))) && ['internships 2031', 'internships 2032'].every(x => q2.some(y => y.startsWith(x))) && !q2.some(y => /202\d/.test(y)) && listQueries().some(y => y.includes(String(new Date().getFullYear() + 1))), q.join(' | '));
}

// Where a person may work and where they need a sponsor, for the questions application forms ask (public/countries.mjs)
{
  const { workPlaces, EVERY_OTHER } = await import('../public/countries.mjs'); const { roleCountries } = await import('../src/posting.mjs');
  const a = workPlaces({ country: 'India', mayWorkIn: ['Germany'], needsSponsorIn: ['United States', EVERY_OTHER] }), none = workPlaces({}), nobody = workPlaces(undefined);
  check('work countries: the one lived in and the ones added; nothing about a country the person never named', a.work.join() === 'India,Germany' && !a.opened.length && a.sponsor.join() === `${EVERY_OTHER},United States` && !none.work.length && !none.sponsor.length && !nobody.work.length, JSON.stringify(a));
  const lives = workPlaces({ country: 'Germany' }), eu = workPlaces({ country: 'Germany', citizenship: ['France'], needsSponsorIn: ['Switzerland'] }), ie = workPlaces({ country: 'India', citizenship: ['Ireland'] });
  check('work countries: a citizenship opens the countries it gives free movement in (EU, UK and Ireland), living there does not, and a country said to need a sponsor is not among them', lives.work.join() === 'Germany' && eu.work.includes('Spain') && eu.work.includes('France') && !eu.work.includes('Switzerland') && !eu.work.includes('United Kingdom') && ie.work.includes('United Kingdom') && ie.work.includes('India') && ie.opened.includes('Germany'), JSON.stringify([lives.work, ie.work.length]));
  check('a role\'s countries: only when every place it names is in a known one', roleCountries({ location: 'Pune, India; Austin, TX' }).join() === 'India,United States' && !roleCountries({ location: 'Pune, India; Remote, EMEA' }).length && !roleCountries({ location: 'Remote' }).length && !roleCountries({}).length && !roleCountries(null).length);
}

// The extension carries its own copy of the code it shares with Lookout (node extension/sync-shared.mjs makes it).
{
  const lib = new URL('../extension/lib/', import.meta.url); const text = u => fs.readFileSync(u, 'utf8').replace(/\r\n/g, '\n'); const files = fs.readdirSync(lib).filter(f => f.endsWith('.mjs'));
  const old = files.filter(f => text(new URL(f, lib)).replace(/^\/\/ Copied from [^\n]*\n/, '') !== text(new URL('../public/' + f, import.meta.url)));
  check('the extension\'s copies of the shared files are the same as Lookout\'s own (else run: node extension/sync-shared.mjs)', files.length >= 2 && !old.length, old.join(', '));
}

// Postings in other languages (R-4.1-25): which language, the facts inside, the title, the level. The postings are made up.
{
  const L = await import('../public/languages.mjs'); const T = await import('../src/titles.mjs'); const K = await import('../src/kind.mjs'); const P = await import('../src/posting.mjs'); const X = await import('../src/taxonomy.mjs'); const E = await import('../src/enrich.mjs'); const O = await import('../public/outcome.mjs'); const { sectionsOf } = await import('../public/skills.mjs');
  const POST = {
    German: ['Softwareentwickler (m/w/d)', `Über uns
Wir sind ein junges Team und bauen seit 15 Jahren Software für Gärtnereien. Wir freuen uns auf dich und deine Ideen.
Deine Aufgaben
- Du entwickelst unsere Anwendungen mit Java und Python weiter und betreust sie im Betrieb.
Dein Profil
- Abgeschlossenes Studium der Informatik oder eine vergleichbare Qualifikation
- Mindestens 3 Jahre Berufserfahrung in der Softwareentwicklung
- Sehr gute Deutschkenntnisse in Wort und Schrift und gute Englischkenntnisse
- Erfahrung mit Kubernetes ist von Vorteil
Wir bieten
- Hybrides Arbeiten mit zwei Tagen im Büro
- Jahresgehalt zwischen 55.000 € und 68.000 €`],
    French: ['Développeur Java H/F', `Qui sommes-nous ?
Nous sommes une petite équipe et nous créons des logiciels pour les jardins depuis 12 ans. Vous rejoignez une entreprise qui aime son métier.
Vos missions
- Vous développez nos applications en Java et Python avec les autres développeurs.
Votre profil
- De formation Bac+5 en informatique ou équivalent
- Vous justifiez d'au moins 4 ans d'expérience dans le développement logiciel
- Vous parlez couramment français et anglais
- La connaissance de Kubernetes serait un plus
Ce que nous offrons
- Télétravail deux jours par semaine
- Rémunération : 45 000 € à 52 000 € brut par an`],
    Spanish: ['Desarrollador Java', `Sobre nosotros
Somos un equipo pequeño y desde hace 10 años creamos programas para los jardines de nuestras ciudades.
Funciones
- Desarrollar nuestras aplicaciones con Java y Python junto con el resto del equipo.
Requisitos
- Grado en Ingeniería Informática o similar
- Al menos 3 años de experiencia en desarrollo de software
- Nivel alto de inglés para trabajar con nuestros clientes
- Se valorará el conocimiento de Kubernetes
Qué ofrecemos
- Modalidad híbrida: dos días de teletrabajo por semana
- Salario: 32.000 € - 38.000 € brutos al año`],
    Portuguese: ['Desenvolvedor Java Pleno', `Quem somos
Somos uma equipe pequena e há 10 anos criamos programas para os jardins das nossas cidades. Você vai trabalhar com pessoas que gostam do que fazem.
Responsabilidades
- Desenvolver nossas aplicações com Java e Python junto com a equipe.
Requisitos
- Ensino superior completo em Ciência da Computação ou áreas afins
- Mínimo de 3 anos de experiência em desenvolvimento de software
- Inglês avançado para falar com nossos clientes
- Será um diferencial conhecer Kubernetes
O que oferecemos
- Trabalho híbrido, com dois dias por semana no escritório`],
    Italian: ['Sviluppatore Java', `Chi siamo
Siamo una piccola squadra e da 10 anni creiamo programmi per i giardini delle nostre città. Lavorerai con persone che amano quello che fanno.
Cosa farai
Attività
- Sviluppare le nostre applicazioni con Java e Python insieme al resto della squadra.
- Seguire il lavoro dalla prima idea alla consegna, con il cliente e con le persone che usano il programma nel loro giardino.
Requisiti
- Laurea in Informatica o Ingegneria
- Almeno 3 anni di esperienza nello sviluppo software
- Ottima conoscenza della lingua inglese
- La conoscenza di Kubernetes costituisce un plus
Cosa offriamo
- Modalità di lavoro ibrida
- RAL: 32.000 € - 38.000 €`],
    Dutch: ['Softwareontwikkelaar', `Over ons
Wij zijn een klein team en maken al 10 jaar programma's voor tuinen. Je werkt met mensen die van hun vak houden en die jou graag helpen.
Wat ga je doen
- Je ontwikkelt onze applicaties met Java en Python samen met het team.
Wat vragen wij
- Een afgeronde hbo-opleiding in de richting van informatica
- Minimaal 3 jaar werkervaring in softwareontwikkeling
- Goede beheersing van de Nederlandse en Engelse taal
- Ervaring met Kubernetes is een pre
Wat bieden wij
- Hybride werken: twee dagen per week thuis
- Een salaris tussen € 3.500 en € 4.800 bruto per maand`],
  };
  const read = (title, description, more = {}) => { const j = { id: 'l1', title, description, company: 'Bramblecode', location: '', country: 'Unknown', skills: [], ...more }; const e = E.enrich(j); return { e, pf: P.readPosting(e) }; };
  const YEARS = { German: 3, French: 4, Spanish: 3, Portuguese: 3, Italian: 3, Dutch: 3 }, DEGREE = { German: 2, French: 3, Spanish: 2, Portuguese: 2, Italian: 2, Dutch: 2 }, ASKS = { German: 'English,German', French: 'English,French', Spanish: 'English', Portuguese: 'English', Italian: 'English', Dutch: 'Dutch,English' };
  for (const [lang, [title, text]] of Object.entries(POST)) {
    const { e, pf } = read(title, text);
    check(`${lang}: the posting's language is known`, L.readingLanguage(text) === lang && pf.wl === lang, `${L.readingLanguage(text)} ${pf.wl}`);
    check(`${lang}: the title is computing work`, e.cs === true, `${e.cs} ${e.specialty} ${T.englishTitle(L.fold(title))}`);
    check(`${lang}: years asked, not the company's age`, e.yearsMin === YEARS[lang] && e.yearsSure === 'stated', `${e.yearsMin} ${e.yearsSure} ${e.yearsQuote}`);
    check(`${lang}: the degree asked, with its line`, pf.dg?.l === DEGREE[lang] && !!pf.dg.q && text.includes(pf.dg.q), JSON.stringify(pf.dg));
    check(`${lang}: the languages asked`, [...(pf.lg?.r || [])].sort().join() === ASKS[lang], JSON.stringify(pf.lg));
    check(`${lang}: hybrid work`, e.workMode === 'Hybrid', e.workMode);
    const sk = n => e.skills.find(s => s.name === n); check(`${lang}: skills by section, a plus is no requirement`, !!sk('Java') && !!sk('Python') && sk('Kubernetes')?.where === 'optional', JSON.stringify(e.skills.map(s => [s.name, s.where])));
  }
  const pay = lang => { const { e } = read(...POST[lang]); return X.payOf(e.salary); };
  for (const [lang, lo, hi] of [['German', 55, 68], ['French', 45, 52], ['Spanish', 32, 38], ['Italian', 32, 38], ['Dutch', 42, 57.6]]) { const p = pay(lang); check(`${lang}: the pay, a dot or a space in thousands`, p && Math.abs(p.min / p.max - lo / hi) < 0.03 && p.min >= lo * 0.95 && p.max <= hi * 1.35, `${read(...POST[lang]).e.salary} ${JSON.stringify(p)}`); }
  check('a dot in thousands is no decimal point, also in an English posting', X.payOf('€61.000 - €72.000')?.max < 100 && X.payOf('$61,000 - $72,000')?.max === 72 && X.payOf('$28.50 - $45.00 per hour')?.min === 59, JSON.stringify([X.payOf('€61.000 - €72.000'), X.payOf('$28.50 - $45.00 per hour')]));

  // the second five, one line for each fact that the stored postings have
  const more = {
    Polish: ['Programista Java', 'O nas\nTworzymy oprogramowanie dla ogrodów i szukamy osoby, która dołączy do naszego zespołu na stałe.\nWymagania\n- Minimum 3 lata doświadczenia w pracy na podobnym stanowisku\n- Wykształcenie wyższe techniczne\n- Bardzo dobra znajomość języka angielskiego\nOferujemy\n- Pracę hybrydową oraz stabilne zatrudnienie w firmie z tradycją i przyjazną atmosferą dla każdego z nas'],
    Swedish: ['Systemutvecklare', 'Om oss\nVi är ett litet team som bygger program för trädgårdar och vi söker dig som vill vara med och utveckla våra tjänster.\nDin profil\n- Minst 3 års erfarenhet av systemutveckling\n- Högskoleutbildning inom data eller motsvarande\n- Du talar och skriver svenska och engelska obehindrat\nVi erbjuder\n- Ett hybrid arbetssätt och en trygg anställning med kollektivavtal och kollegor som hjälper dig'],
    Danish: ['Softwareudvikler', 'Om os\nVi er et lille team, der bygger programmer til haver, og vi søger dig, som vil være med til at udvikle vores løsninger.\nDine kvalifikationer\n- Mindst 3 års erfaring med softwareudvikling\n- Du har en bachelor i datalogi eller tilsvarende\n- Du taler og skriver flydende dansk og engelsk\nVi tilbyder\n- En hybrid arbejdsplads med gode kolleger og frihed til at planlægge din egen uge'],
    Norwegian: ['Systemutvikler', 'Om oss\nVi er et lite team som lager programmer for hager, og vi ser etter deg som vil være med på å utvikle tjenestene våre.\nKvalifikasjoner\n- Minst 3 års erfaring med systemutvikling\n- Høyere utdanning på bachelornivå innen informatikk\n- Du behersker norsk og engelsk både skriftlig og muntlig\nVi tilbyr\n- Et godt arbeidsmiljø og hyggelige kolleger som du kan lære mye av hver dag'],
    Finnish: ['Ohjelmistokehittäjä', 'Meistä\nOlemme pieni tiimi ja rakennamme ohjelmia puutarhoille. Etsimme sinua, joka haluat kehittää palvelujamme yhdessä kanssamme.\nOdotamme sinulta\n- Vähintään 3 vuoden kokemusta ohjelmistokehityksestä\n- Soveltuva korkeakoulututkinto\n- Sujuva suomen ja englannin kielen taito\nTarjoamme\n- Mukavan työyhteisön, joka on aina valmis auttamaan sinua, sekä hyvät työvälineet ja joustavan työajan'],
  };
  for (const [lang, [title, text]] of Object.entries(more)) {
    const { e, pf } = read(title, text);
    check(`${lang}: language, title, years, degree and English asked`, pf.wl === lang && e.cs === true && e.yearsMin === 3 && !!pf.dg && !!pf.lg?.r?.includes('English'), JSON.stringify([pf.wl, e.cs, e.yearsMin, pf.dg, pf.lg]));
  }
  check('a posting in Czech is recognised, and nothing is read from it as if it were English', L.textLanguage('Hledáme kolegu na pozici vývojáře. Jsme malý tým, který je součástí firmy a práce je pro nás radost. Pokud máte zkušenosti s vývojem nebo jste studentem, ozvěte se nám a pojďte do našeho týmu, že budeme rádi.') === 'Czech' && !L.READ.includes('Czech'));
  const EN = 'About us\nWe are a small team and we build software for gardens. You will work with people who like their craft.\nRequirements\n- 3+ years of experience with Java\n- A good Umlaut on your keyboard: Müller, Café and jalapeño are in our data\n- Fluent English for the calls with our customers';
  check('an English posting is read by the English rules only', L.readingLanguage(EN) === '' && L.textLanguage(EN) === '' && read('Backend Engineer', EN).e.yearsMin === 3);

  // facts that set a role aside
  const de = extra => `${POST.German[1]}\n${extra}`;
  check('German: enrolled as a student', read('Werkstudent Softwareentwicklung (m/w/d)', de('Voraussetzung ist, dass du an einer Hochschule immatrikuliert bist.')).pf.en === 1);
  check('French: a "convention de stage" is only for students', read('Stage développeur H/F', `${POST.French[1]}\nVotre profil\n- Stage de 6 mois avec convention de stage obligatoire`).pf.en === 1);
  { // the language a letter and free answers are written in (src/writein.mjs, R-4.5-14): only one the person knows
    const W = await import('../src/writein.mjs'); const de = { title: POST.German[0], description: POST.German[1] }; const en = { title: 'Software Engineer', description: 'You will build the services our customers use with the team, and you will own what you ship. We are looking for someone who has worked with Python and who can explain their work to others.' };
    const me = (languages, more = {}) => { const p = { languages, ...more }; return [O.personOf(p), p]; };
    const says = (job, ...a) => W.writeIn(job, ...me(...a)).language;
    check('writing: in the posting\'s language only for someone who lists it', says(de, ['English', 'German']) === 'German' && says(de, ['English', 'Hindi']) === 'English' && says(de, []) === 'English' && says(en, ['German', 'English']) === 'English' && says(null, []) === 'English' && says(en, ['German']) === 'German', [says(de, ['English', 'German']), says(de, ['English', 'Hindi']), says(de, []), says(en, ['German', 'English']), says(null, []), says(en, ['German'])].join());
    const own = { pitch: 'Ich bin Entwickler und arbeite seit drei Jahren mit Java und Python für eine Gärtnerei. Ich suche eine neue Stelle bei einem Team, das mit mir zusammen gute Software für die Kunden baut und sich über neue Ideen freut.' };
    check('writing: a profile written in German shows that its person knows German', says(de, [], own) === 'German' && W.notTheirs(POST.German[1], ...me([], own)) === '', says(de, [], own));
    const no = W.notTheirs(POST.German[1], ...me(['English', 'Hindi']));
    check('writing: a text in a language the person does not list is refused in words, one in English or one they know is not', /written in German, which is not among the person's languages \(English and Hindi\)\. Write it in English/.test(no) && !W.notTheirs(POST.German[1], ...me(['German'])) && !W.notTheirs(en.description, ...me(['English'])) && !W.notTheirs('Ja, sofort.', ...me(['English'])), no);
    check('writing: the reason says never to write in a language the person does not list, and to leave the CV as it is', /never write in it/.test(W.writeIn(de, ...me(['English'])).why) && /Keep the CV in the language of the profile/.test(W.writeIn(de, ...me(['German'])).why));
  }
  check('German: a wish is no demand', !(read('Softwareentwickler (m/w/d)', POST.German[1].replace('- Sehr gute Deutschkenntnisse in Wort und Schrift und gute Englischkenntnisse', '- Französischkenntnisse sind von Vorteil')).pf.lg?.r || []).includes('French'));
  { const me = O.personOf({ languages: ['English'], country: 'Germany', yearsExp: 6, degree: 'Master' }); const role = read('Softwareentwickler (m/w/d)', POST.German[1], { location: 'Berlin, Germany', country: 'Germany' }); const r = O.outcomeOf(role.e, role.pf, me); check('a German posting that asks for German and English: German is missing on the profile and the role says so', [r.why, ...(r.also || []).map(x => x.why || x), ...r.open.map(x => x.line)].join(' ').includes('German'), JSON.stringify([r.o, r.why, r.open])); }

  check('French: "Bac+2 et 5 ans d\'expérience" is five years, not two to five', (e => e.yearsMin === 5 && !e.yearsMax)(read('Développeur H/F', POST.French[1].replace("Vous justifiez d'au moins 4 ans d'expérience dans le développement logiciel", "De formation Bac+2 et 5 ans d'expérience")).e));
  check('unpaid, with and without its accents, and never from leave', read('Stage développeur', POST.French[1] + '\nStage non rémunéré').pf.up === 1 && read('Stage', POST.Dutch[1] + '\nDit is een onbetaalde stage.').pf.up === 1 && !read('Développeur H/F', POST.French[1] + '\nCongé sabbatique non rémunéré possible').pf.up);
  check('Dutch: a master (WO) is a master', read('AI Engineer', POST.Dutch[1].replace('Een afgeronde hbo-opleiding in de richting van informatica', 'Een afgeronde masteropleiding (WO) in een technische richting')).pf.dg?.l === 3);
  check('Spanish: "la carrera profesional de tus sueños" is no degree', !read('Ejecutivo de Cuentas', POST.Spanish[1].replace('- Grado en Ingeniería Informática o similar', '- Ganas de lograr la carrera profesional de tus sueños')).pf.dg);
  check('French: "formation souhaitée" is a wish, not a demand', !read('Développeur H/F', POST.French[1].replace("- De formation Bac+5 en informatique ou équivalent\n", '') + '\nFormation souhaitée\n- Bac +5, école d\'ingénieur').pf.dg);
  check('German: a branch that is "ein Plus, aber kein Muss" says nothing about the years', read('Schlosser (m/w/d)', POST.German[1].replace('- Mindestens 3 Jahre Berufserfahrung in der Softwareentwicklung', '- Erfahrung in der Lebensmittelbranche ist ein Plus, aber kein Muss')).e.yearsMin === null);
  check('Swedish: no experience needed is 0 years', read('Väktare', more.Swedish[1].replace('- Minst 3 års erfarenhet av systemutveckling', '- Du behöver inte ha tidigare erfarenhet från branschen')).e.yearsMin === 0);
  check('Spanish: a wish in brackets does not reach the next language', (read('Ingeniero', POST.Spanish[1].replace('- Nivel alto de inglés para trabajar con nuestros clientes', '- Nivel intermedio de inglés (se valorará un nivel avanzado) y dominio fluido del español')).pf.lg?.r || []).sort().join() === 'English,Spanish');
  check('an official security check is only something to check', (r => !r.cz && r.czs?.k === 'vetting')(read('Systemadministrator (m/w/d)', de('Eine Sicherheitsüberprüfung (Ü2) wird vor der Einstellung durchgeführt.')).pf));

  // titles: computing, another profession, and not sure
  const cs = t => K.classify({ title: t }).cs;
  for (const [want, titles] of [[true, ['Softwareentwicklung', 'Softwareontwikkelaar', 'Ingénieur logiciel embarqué', 'Ingeniero de datos', 'Administrador de sistemas', 'Werkstudent Informatik (m/w/d)', 'Analista de segurança da informação', 'Technicien Support Informatique H/F', 'Mjukvaruutvecklare', 'IT-Systemadministrator (m/w/d)', 'Programista Python', 'Operador/a de Sistemas 24x7', 'Administrador de redes', 'Architecte solution']],
    [false, ['Vertriebsleiter (m/w/d)', 'Verkäufer Teilzeit', 'Infirmier H/F', 'Ingénieur mécanique', 'Contable', 'Verpleegkundige', 'Auxiliaire de vie', 'Bauleiter Tiefbau', 'Lagermitarbeiter (m/w/d)', 'Engenheiro de Segurança do Trabalho', 'Junior Projektleiter | Bautechnik', 'Commis de cuisine', 'Recepcionista', 'Elektriker', 'Ausbildung zur/zum Fachlagerist/in (m/w/d/) 2027', 'Inspetor de Qualidade']],
    [null, ['SAP Key User Logistik (m/w/d)', 'B2B-Verkaufsspezialist - KI & Software', 'Projektmitarbeiter (m/w/d)', 'Administrador de contratos']]]) for (const t of titles) check(`title "${t}": ${want === null ? 'not sure' : want ? 'computing' : 'another profession'}`, cs(t) === want, `${cs(t)} ${T.englishTitle(L.fold(t))}`);
  const english = ['Senior Software Engineer', 'Test Center Administrator - Macon, GA', 'Stage Manager', 'Late Stage Growth Lead', 'Principal Engineer, Stage', 'AI Stylist', 'HRBP', 'Tischler Labs: Data Engineer', 'Media Manager', 'CDD Operations Associate', 'KYC/CDD Analyst', 'Temporal Workflow Engineer', 'Staff Engineer - Die Attach', 'Data Entry Clerk, Des Moines, IA', 'Student Success Manager', 'Director, Product', 'Early-Stage Investor'];
  check('an English title is never put into other words', english.every(t => T.englishTitle(L.fold(t)) === L.fold(t)), english.filter(t => T.englishTitle(L.fold(t)) !== L.fold(t)).map(t => `${t} => ${T.englishTitle(L.fold(t))}`).join('; '));
  // everyday computing titles per language, and titles in the same words that are other work (tests/computing-titles.mjs)
  const list = await import('./computing-titles.mjs'); const isIt = t => K.classify({ title: t }).cs === true, open = new Set(list.STILL_OPEN);
  for (const [lang, jobs] of Object.entries(list.COMPUTING)) { const all = Object.values(jobs).flatMap(x => x.split('|')), missed = all.filter(t => !isIt(t) && !open.has(t)); check(`${lang}: ${all.filter(isIt).length} of ${all.length} everyday computing titles are read as computing work, the others are known`, !missed.length, missed.map(t => `${t} => ${T.englishTitle(L.fold(t))}`).join('; ')); }
  check(`none of ${list.NOT_COMPUTING.length} titles of other work is read as computing`, !list.NOT_COMPUTING.some(isIt), list.NOT_COMPUTING.filter(isIt).join('; '));
  check('a summer job as a guard is no computing work, one in IT is', !isIt('Väktare till Storbolaget Nyköping - Sommarjobb') && !isIt('Sommerjobb butikk') && isIt('Sommerjobb IT'));
  check('a student title keeps the kind of work it names', K.classify({ title: 'Płatny staż w dziale IT - .NET developer (k/m)' }).kind === 'Software Engineering' && K.classify({ title: 'CS27 - Stage - Bac+5 - Assistant chef de produit (H/F)' }).cs === false);
  // a currency written as a word is that currency, never dollars; a name that several share counts as no pay
  for (const [said, same] of [['42.000 - 54.000 Euro per year', 'EUR 42.000 - 54.000'], ['1200 euros brut/mois', '1200 € brut/mois'], ['1000euro/mese', '1000 € per month'], ['15,50 Euro/Stunde', '€15.50 per hour'], ['31,40zł/h', 'PLN 31.40 per hour'], ['8 000 - 12 000 złotych brutto miesięcznie', 'PLN 8000 - 12000 per month'], ['35 000 - 42 000 kronor per månad', 'SEK 35000 - 42000 per month'],
    ["85'000 - 95'000 Franken pro Jahr", 'CHF 85000 - 95000 per year'], ['60 000 francs suisses par an', 'CHF 60000 per year'], ['40,000 - 50,000 pounds per year', '£40,000 - £50,000'], ['60,000 Canadian dollars per year', 'CAD 60000 per year'], ['60,000 - 70,000 dollars per year', '$60,000 - $70,000'], ['725.000 kr. - 965.000 kr. DKK', 'DKK 725000 - 965000']]) check(`pay "${said}" counts as "${same}"`, X.payOf(said) && JSON.stringify(X.payOf(said)) === JSON.stringify(X.payOf(same)), JSON.stringify([X.payOf(said), X.payOf(same)]));
  for (const said of ['45 000 kr/månad', '45 000 kroner per måned', '300 000 francs par mois', '20000 pesos per month', '310.300 Lei - 415.500 Lei RON', 'CLP 76K – CLP 100K']) check(`pay "${said}": no amount in dollars is made of it`, X.payOf(said) === null, JSON.stringify(X.payOf(said)));
  // a dollar sign with a country's letters is that country's dollar, also when the pay is taken from the text
  for (const [said, same] of [['CA$60,000 - CA$80,000', 'CAD 60000 - 80000'], ['C$45/hour', 'CAD 45 per hour'], ['A$145K – A$200K', 'AUD 145K - 200K'], ['NZ$100,000', 'NZD 100000'], ['S$9,000 per month', 'SGD 9000 per month'], ['US$150K – US$180K', '$150K - $180K'], ['Up to$150K', '$150K'], ['$150,000 - $180,000 or CA$140,000', '$150,000 - $180,000']]) check(`pay "${said}" counts as "${same}"`, X.payOf(said) && JSON.stringify(X.payOf(said)) === JSON.stringify(X.payOf(same)), JSON.stringify([X.payOf(said), X.payOf(same)]));
  check('Mexican pesos and reais are not dollars', ['MX$30,000 a month', 'MX$640K – MX$960K', 'R$ 5.000 por mês', 'NT$60,000 a month'].every(s => X.payOf(s) === null));
  const { cleanSalary, extractPay } = await import('../src/enrich.mjs'); const paid = text => cleanSalary(extractPay(text)?.s || '', 'Full-time');
  check('the letters and both figures are kept when pay is read from the text', paid('Annual base salary from CA$107,000–CA$165,000.') === 'CA$107,000 - CA$165,000.' && paid('Pay range: MX$75,000 to MX$100,000 per month') === 'MX$75,000 to MX$100,000 per month' && paid('Pay range: $75,000 — $100,000') === '$75,000 - $100,000', [paid('Annual base salary from CA$107,000–CA$165,000.'), paid('Pay range: MX$75,000 to MX$100,000 per month'), paid('Pay range: $75,000 — $100,000')].join(' | '));
  check('pay in a currency with no rate here is still shown as written', cleanSalary('45 000 kroner per måned', 'Full-time') === '45 000 kroner per måned' && cleanSalary('MX$525K – MX$640K', 'Full-time') === 'MX$525K – MX$640K');
  // plain IT jobs in English (the user's yes, 2026-12-29); a closer name of the work wins
  for (const t of ['IT Architect', 'IT Apprentice', 'IT Working Student (m/f/x)', 'IT Trainee', 'Summer IT Internship', 'Intern, IT', 'Internship IT']) check(`title "${t}": IT work`, (k => k.cs === true && k.kind === 'IT & Support')(K.classify({ title: t })), JSON.stringify(K.classify({ title: t })));
  check('...and the work a title names more closely stays the kind', K.classify({ title: 'IT Internship - AI Engineer' }).kind === 'AI / ML' && K.classify({ title: 'Trainee IT Recruiter' }).cs === false && K.classify({ title: 'Sales Intern, IT' }).cs === false);
  check('...nor given a level or sort of job by a word of another language', english.every(t => L.titleSigns(t) === null), english.filter(t => L.titleSigns(t)).join('; '));

  // level and sort of job from the title
  for (const [t, type, level] of [['Prácticas en marketing', 'Internship', 'Intern'], ['Tirocinio curriculare', 'Internship', 'Intern'], ['Staż w dziale IT', 'Internship', 'Intern'], ['Pflichtpraktikum Einkauf', 'Internship', 'Intern'], ['Développeur - Stage 6 mois', 'Internship', 'Intern'], ['Duales Studium Informatik', 'Apprenticeship', 'Not stated'], ['Apprenti développeur', 'Apprenticeship', 'Not stated'], 
    ['Développeur débutant', 'Full-time', 'Entry'], ['Analista Júnior', 'Full-time', 'Entry'], ['Desenvolvedor Pleno', 'Full-time', 'Mid'], ['Desarrollador Semi Senior', 'Full-time', 'Mid'], ['Desenvolvedor Sênior', 'Full-time', 'Senior'], ['Directeur technique', 'Full-time', 'Senior+'], ['Assistenz der Geschäftsführung', 'Full-time', 'Not stated'], ['Abteilungsleiter - Ausbildung', 'Full-time', 'Senior+'], ['Verkäufer in Teilzeit', 'Part-time', 'Not stated'], ['Verkäufer in Voll- oder Teilzeit', 'Full-time', 'Not stated'], ['Technicien (CDD)', 'Contract', 'Not stated'], ['Technicien CDI/CDD', 'Full-time', 'Not stated'], ['Entwickler, unbefristet', 'Full-time', 'Not stated']]) check(`title "${t}": ${type}, ${level}`, E.inferType(t) === type && E.inferLevel(t) === level, `${E.inferType(t)} ${E.inferLevel(t)}`);
  check('the level word is shown as the title has it', O.titleLevel({ title: 'Desenvolvedor Sênior' }).word === 'Sênior' && O.titleLevel({ title: 'Direktor IT' }).word === 'Direktor' && O.titleLevel({ title: 'Senior Engineer' }).word === 'Senior');
  check('text to read has one sign for each sign, without its accents, curly quotes, bullets and emoji', (t => L.plain(t) === '"modele hybride" · 2 jours de teletravail   ' && L.plain(t).length === t.length)('“Modèle hybride” • 2 jours de télétravail 🔍'), JSON.stringify(L.plain('“Modèle hybride” • 2 jours de télétravail 🔍')));
  check('...so a heading that ends in an emoji is a heading', L.foreignHeading('¿Qué necesitas para unirte al equipo? 🔍', 'Spanish') === 'required');
  check('headings in other languages cut the posting into its parts', ['required', 'optional', 'role', 'company'].every(k => sectionsOf(POST.German[1]).some(x => x.kind === k)), [...new Set(sectionsOf(POST.German[1]).map(x => x.kind))].join());

  // what is stored already is read again once
  const { dir: ldir } = await makeData(); const { Store: St } = await import('../src/store.mjs'); const log0 = console.log;
  const quiet = async f => { console.log = () => { }; try { return await f(); } finally { console.log = log0; } };
  try {
    await quiet(async () => {
      const s = new St(ldir); await s.load(); const base = s.state.jobs[0];
      const add = (id, title, description, more) => { const j = { ...base, id, title, description, company: 'Bramblecode', url: `https://example.test/${id}`, urls: [`https://example.test/${id}`], type: 'Full-time', level: 'Not stated', levelHint: '', salary: '', skills: [], requirements: [], ...more }; s.state.jobs.push(j); s.byId.set(id, j); };
      add('lang-de', 'Softwareentwickler (m/w/d)', POST.German[1]); add('lang-es', 'Prácticas desarrollo de software', POST.Spanish[1], { salary: '900 € al mes' }); add('lang-en', 'Backend Engineer', EN, { level: 'Senior+', type: 'Contract' });
      add('lang-ca', 'Backend Engineer, Toronto', `${EN}\nAnnual base salary from CA$107,000–CA$165,000.`, { salary: '$107,000' }); add('lang-us', 'Backend Engineer, Boston', `${EN}\nAnnual base salary from $107,000 to $165,000.`, { salary: '$107K' });
      delete s.state.languagesRead; s.touch(); await s.save(); await s.close();
    });
    const s = await quiet(async () => { const x = new St(ldir); await x.load(); return x; }); const at = id => s.byId.get(id), a = at('lang-de'), b = at('lang-es'), c = at('lang-en');
    check('stored roles in other languages are read again once: skills, pay, years, level', a?.skills.some(x => x.name === 'Java') && /55/.test(a.salary) && a.yearsMin === 3 && a.level === 'Mid' && s.state.languagesRead === 1, JSON.stringify([a?.skills.length, a?.salary, a?.yearsMin, a?.level]));
    check('...the sort of job too, and a pay that was there stays', b?.type === 'Internship' && b.level === 'Intern' && b.salary === '900 € al mes', JSON.stringify([b?.type, b?.level, b?.salary]));
    check('...and an English one is left as it was', c?.level === 'Senior+' && c.type === 'Contract' && !c.skills.length, JSON.stringify([c?.level, c?.type, c?.skills.length]));
    check('...the pay in Canadian dollars gets its letters and its second figure, a source\'s own figure stays', at('lang-ca')?.salary === 'CA$107,000 - CA$165,000.' && at('lang-us')?.salary === '$107K', JSON.stringify([at('lang-ca')?.salary, at('lang-us')?.salary]));
    await quiet(() => s.close());
  } finally { await removeDir(ldir); }

  // the extension uses the same code
  const { default: path } = await import('node:path'); const { APP } = await import('./lib.mjs'); const text = f => fs.readFileSync(path.join(APP, f), 'utf8').replaceAll('\r\n', '\n');
  for (const f of ['skills.mjs', 'filters.mjs', 'languages.mjs']) check(`extension/lib/${f} is the same as public/${f} (node extension/sync-shared.mjs)`, text(`extension/lib/${f}`).replace(/^[^\n]*\n/, '') === text(`public/${f}`));
}

process.exitCode = done() ? 1 : 0;
