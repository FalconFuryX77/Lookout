// The whole internet, replaced: loaded before the scanner (node --import) by the check that an experimental careers site is
// asked for nothing while its switch is off. The scanner then runs as it does for a person, with every timer, but no
// request leaves this computer: each one is written to LOOKOUT_FAKE_WEB_LOG and answered here. Lookout's own guard
// (src/netguard.mjs) wraps this stand-in, so what the guard refuses is never written.
import fs from 'node:fs';
import https from 'node:https';
import dns from 'node:dns/promises';

const LOG = process.env.LOOKOUT_FAKE_WEB_LOG;
const note = url => fs.appendFileSync(LOG, `${url}\n`);
const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input?.url || input); const u = new URL(url);
  if (['127.0.0.1', 'localhost'].includes(u.hostname)) return real(input, init);
  note(url);
  // a short link from a list leads to Amazon's or Apple's site
  if (u.hostname === 'bit.ly') return new Response(null, { status: 302, headers: { location: 'https://www.amazon.jobs/en/jobs/10600009/x' } });
  if (u.hostname === 'tinyurl.com') return new Response(null, { status: 302, headers: { location: 'https://jobs.apple.com/en-us/details/200600009/x' } });
  if (u.hostname === 'amazonrobotics.com') return new Response(null, { status: 302, headers: { location: 'https://www.amazon.com/robotics' } }); // a company's likely address that leads to Amazon's own
  // a platform whose boards all have new postings, as after days away: 12 each, and 13 at "bigpush"
  if (u.hostname === 'boards-api.greenhouse.io' && process.env.LOOKOUT_FAKE_BUSY) {
    const [, , , board, , id] = u.pathname.split('/'); const job = i => ({ id: i, title: `Software Engineer ${i}`, absolute_url: `https://boards.greenhouse.io/${board}/jobs/${i}`, location: { name: 'Bengaluru, India' }, updated_at: new Date().toISOString(), ...(id || u.search ? { content: 'You will write Python services.' } : {}) });
    return new Response(JSON.stringify(id ? job(Number(id)) : { jobs: Array.from({ length: board === 'bigpush' ? 13 : 12 }, (_, i) => job(1000 + i)) }), { status: 200 });
  }
  if (u.hostname === 'boards-api.greenhouse.io') return new Response('slow down', { status: 429 }); // a platform that refuses this computer for a while
  if (u.pathname === '/en/search.json') return new Response(JSON.stringify({ error: null, hits: 0, jobs: [] }), { status: 200 });
  return new Response('not here', { status: 404 });
};
https.get = https.request = (url) => { note(String(url?.href || url?.hostname || url)); throw new Error('no internet in this check'); };
dns.lookup = async () => [{ address: '93.184.216.34', family: 4 }];
