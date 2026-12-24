// Made-up data for the tests: invented companies on the reserved .example domain, invented people, no real
// listings. Built fresh for every run in a temporary folder, through the app's own Store, so it is saved in the
// same format the app uses. Nothing here comes from anyone's real Lookout data.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store, DEFAULT_FILTER_SETS } from '../src/store.mjs';

export const COMPANIES = ['Quillfeather Labs', 'Tidewater Robotics', 'Bramblecode', 'Kestrel Systems', 'Orbitfold', 'Lumen Harbor', 'Saffron Stack', 'Pebblejar AI', 'Cinderbyte', 'Marlowe Data'];
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const TITLES = ['Software Engineering Intern', 'Backend Engineer', 'Frontend Developer', 'Machine Learning Intern', 'Data Engineer', 'DevOps Engineer', 'Mobile Developer (iOS)', 'Security Engineer'];
const PLACES = ['Bengaluru, India', 'Remote', 'Pune, India', 'San Francisco, CA', 'London, United Kingdom', 'Hyderabad, India'];
const SKILLS = [['Python', 'SQL', 'Docker'], ['TypeScript', 'React', 'Node.js'], ['Go', 'Kubernetes', 'AWS'], ['Python', 'PyTorch', 'NumPy'], ['Java', 'Spring', 'PostgreSQL'], ['Swift', 'iOS', 'Git']];

function description(title, company, skills, i) {
  return [
    `${company} builds tools that make everyday work a little easier. We are a small team and every engineer ships to customers in their first month.`,
    `About the role`,
    `As a ${title} you will design, build and run parts of our product with the rest of the engineering team. You will own features from the first sketch to production.`,
    `What you will do`,
    `• Build and maintain services written in ${skills[0]}`,
    `• Work with ${skills[1]} every day and review your teammates' code`,
    `• Ship small changes often and watch how customers use them`,
    `What we look for`,
    `• ${i % 3 === 0 ? 'No prior experience needed' : `${1 + (i % 3)}+ years of experience`} with ${skills[0]} or a similar language`,
    `• Comfortable with ${skills[2]} and version control`,
    `• Clear writing and a habit of asking questions`,
    `We offer a learning budget, flexible hours and a friendly team.`,
  ].join('\n');
}

/** Roles: every company gets six of the eight titles, so each kind of work is hired for by several companies. */
export function roles(now = Date.now()) {
  const out = [];
  COMPANIES.forEach((company, c) => {
    for (let k = 0; k < 6; k++) {
      const i = c * 6 + k; const title = TITLES[(c + k) % TITLES.length]; const skills = SKILLS[i % SKILLS.length];
      const minutesAgo = i < 8 ? 10 + i * 6 : i < 30 ? 60 * (2 + i) : 60 * 24 * (2 + (i % 18));
      const exact = i % 4 !== 3;
      const posted = new Date(now - minutesAgo * 60e3);
      out.push({
        source: 'ats', title, company, companyUrl: `https://${slug(company)}.example`,
        url: `https://jobs.example/${slug(company)}/roles/${1000 + i}`,
        location: PLACES[i % PLACES.length], description: description(title, company, skills, i),
        postedAt: exact ? posted.toISOString() : posted.toISOString().slice(0, 10) + 'T00:00:00.000Z', precision: exact ? 'minute' : 'date',
      });
    }
  });
  // a plain title and a talent pool, for the "may not be a real opening" labels
  out.push({ source: 'ats', title: 'Software Engineer', company: 'Kestrel Systems', companyUrl: 'https://kestrelsystems.example', url: 'https://jobs.example/kestrelsystems/roles/2001', location: 'Remote', description: description('Software Engineer', 'Kestrel Systems', SKILLS[1], 1), postedAt: new Date(now - 3 * 36e5).toISOString(), precision: 'minute' });
  out.push({ source: 'ats', title: 'Talent Pool - Software Engineering', company: 'Orbitfold', companyUrl: 'https://orbitfold.example', url: 'https://jobs.example/orbitfold/roles/2002', location: 'Remote', description: 'Join our talent pool. We will reach out when a role that fits you opens. ' + description('Software Engineer', 'Orbitfold', SKILLS[0], 2), postedAt: new Date(now - 5 * 36e5).toISOString(), precision: 'minute' });
  return out;
}

// Hostile values a listing could carry, to prove the window never runs them.
export const HOSTILE = {
  company: 'Zz Hostile Example',
  website: "https://x');window.__pwned=1;('.example/",
  applyUrl: 'javascript:window.__pwned=2',
  sourceUrl: 'javascript:window.__pwned=3',
};

/** Build a fresh data folder. Returns { dir, ids } where ids names a few roles the tests look for. */
export async function makeData(dir = path.join(os.tmpdir(), `lookout-test-${process.pid}-${Date.now()}`)) {
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const store = new Store(dir); await store.load();
  const S = store.state; const now = Date.now();
  // no alerts of any kind, no outside lists, no LinkedIn searches
  Object.assign(S.settings, { ntfyServer: 'https://ntfy.invalid', ntfyTopic: '', ntfyToken: '', desktopNotify: false, discover: false, autoUpdateList: false, linkedinSearches: [], scope: 'computing' });
  S.filterSets = DEFAULT_FILTER_SETS.map(f => ({ ...f, alert: false }));
  // loudness stored the way it was before ntfy's five-step scale (Silent, Short buzz, Long buzz): Lookout moves it over
  S.settings.loudness = { apply: 'short', funded: 'long', intern: 'silent', other: 'short', digest: 'short' }; S.filterSets[0].loud = 'long';
  S.profiles = [{ id: 'p1', label: 'Test Person' }]; S.activeProfile = 'p1';
  S.platformHarvest = 1; S.rootPass = 1; S.boardVerifyMigrated = 1;
  // as if "Scan my links" had read a GitHub account whose one repository is written in Python
  S.settings.profile = { ...S.settings.profile, scan: { at: new Date(now).toISOString(), browser: '', notes: [], foundLinks: {}, github: { user: 'test-person', profile: {}, rateLeft: 50, rateReset: 0, repos: [{ name: 'demo-api', url: 'https://github.example/test-person/demo-api', description: '', pushedAt: new Date(now - 20 * 864e5).toISOString(), sizeKB: 300, stars: 0, evidence: [{ skill: 'Python', kind: 'language', weight: 0.6, detail: 'main 80%' }] }] } } };
  const ids = {};
  for (const r of roles(now)) { const { job } = store.ingest(r); if (!job) throw new Error(`fixture role was refused: ${r.company} · ${r.title}`); }
  // Recent alerts (R-4.8-10): made-up rows of the last days, one in each state, logged only (nothing is ever sent from here)
  { const st = [['sent'], ['digest', { n: 2 }], ['roundup', { n: 3 }], ['held', { heldFor: 'gap' }], ['held', { heldFor: 'quiet' }], ['expired'], ['down'], ['app'], ['repeat']];
    S.alerts = S.jobs.slice(0, st.length).map((j, i) => ({ id: `fx${i}`, at: new Date(now - i * 7 * 36e5).toISOString(), jobId: j.id, title: j.title, company: j.company, unit: '', places: [j.location].filter(Boolean), sets: ['Fits your profile'], reason: 'Fits your profile by Lookout\'s rules: an internship in Backend work.', channel: '', state: st[i][0], ...(st[i][1] || {}) })); }
  for (const [i, company] of COMPANIES.entries()) {
    const site = `https://${slug(company)}.example`;
    const c = store.upsertCompany(company, { website: site });
    c.contacts = { v: 2, website: site, domain: `${slug(company)}.example`, emails: [{ email: `careers@${slug(company)}.example`, role: 'Hiring', source: 'Company website', url: `${site}/careers`, confidence: 'published' }], guesses: [],
      // one founder stated in the site's structured data, and one name read from a single line of text ("Check this");
      // the second company has only the uncertain kind
      founders: [...(i === 1 ? [] : [{ name: `Founder ${i + 1} Example`, role: 'Co-founder', linkedin: '', x: '', sources: [{ label: 'Company website (structured data)', url: site }], caution: false }]),
        ...(i < 2 ? [{ name: `Maybe Person${i + 1}`, role: 'Founder', linkedin: '', x: '', sources: [{ label: 'Company website', url: `${site}/about` }], caution: true }] : [])],
      socials: {}, pagesChecked: [site], checkedAt: new Date(now).toISOString() };
    if (i < 4) c.funding = [{ url: `https://news.example/${slug(company)}-raises`, stage: i % 2 ? 'Seed' : 'Series A', amount: `$${4 + i}M`, publishedAt: new Date(now - (3 + i) * 864e5).toISOString(), publisher: 'Example News' }];
  }
  // a company that raised money nine days ago and has posted nothing yet: the "likely to hire soon" case
  store.upsertCompany('Fennel Harbor', { website: 'https://fennelharbor.example', funding: [{ url: 'https://news.example/fennelharbor-raises', stage: 'Seed', amount: '$3M', publishedAt: new Date(now - 9 * 864e5).toISOString(), publisher: 'Example News' }] });
  // a role carrying hostile values, as a careless or malicious list could hand over
  {
    // an internship needing no experience, so it shows in the list for the test profile (0 years)
    const { job } = store.ingest({ source: 'ats', title: 'Software Engineering Intern (Platform)', company: HOSTILE.company, companyUrl: HOSTILE.website, url: 'https://jobs.example/hostile/roles/1', location: 'Remote', description: description('Software Engineering Intern', HOSTILE.company, SKILLS[2], 0), postedAt: new Date(now - 20 * 60e3).toISOString(), precision: 'minute' });
    const c = store.upsertCompany(HOSTILE.company, { website: HOSTILE.website });
    c.domain = new URL(HOSTILE.website).hostname; // what the app would work out from that link
    job.applyUrl = HOSTILE.applyUrl; job.sources[0].url = HOSTILE.sourceUrl;
    ids.hostile = job.id;
  }
  const find = (company, title) => S.jobs.find(j => j.company === company && j.title === title);
  ids.rich = find('Quillfeather Labs', 'Software Engineering Intern').id;
  ids.plain = find('Kestrel Systems', 'Software Engineer').id;
  ids.pool = find('Orbitfold', 'Talent Pool - Software Engineering').id;
  // a pipeline: three saved, one applied, one interviewing
  const at = new Date(now - 864e5).toISOString();
  const pick = S.jobs.filter(j => ![ids.rich, ids.plain, ids.pool, ids.hostile].includes(j.id)).slice(5, 10);
  ['saved', 'saved', 'saved', 'applied', 'interview'].forEach((status, k) => { S.tracking[pick[k].id] = { status, hidden: false, note: '', at }; });
  ids.tracked = pick.map(j => j.id);
  // ...and one written to nine days ago with nothing heard back: the "Any reply?" case
  const waiting = S.jobs.filter(j => ![ids.rich, ids.plain, ids.pool, ids.hostile, ...ids.tracked].includes(j.id))[12];
  S.tracking[waiting.id] = { status: 'contacted', hidden: false, note: '', at: new Date(now - 9 * 864e5).toISOString() };
  ids.waiting = waiting.id;
  // the two careers sites as their readers leave them: one read a while ago and going on, one asked to slow down
  const ago = m => new Date(now - m * 60e3).toISOString();
  S.sourceStatus['google-careers'] = { ok: true, at: ago(12), runs: 9, fetched: 20, added: 1, seen: 180, unique: 44, error: '', rest: '', restWhy: '', cursor: { pass: 9, lists: { India: { at: now, shown: [20, 230] }, 'India:intern': { at: now, shown: [3, 3] }, world: { at: now, shown: [20, 2484] } } } };
  S.sourceStatus['microsoft-careers'] = { ok: true, at: ago(3), runs: 30, fetched: 0, added: 0, seen: 300, unique: 120, error: '', rest: new Date(now + 3 * 36e5).toISOString(), restWhy: 'Microsoft asked Lookout to slow down, so Lookout leaves it alone until 18:40.', cursor: { pass: 30, pauseUntil: now + 3 * 36e5, lists: { India: { at: now, count: 192, fullAt: now, walk: null }, world: { at: now, count: 1997 }, remote: { at: now, count: 260, fullAt: now } } } };
  store.touch(); await store.save(); store.db?.close();
  return { dir, ids };
}
