// Updates from the project on GitHub, so a copy of Lookout opened years from now is still current:
//   - the board list (starter/sources.json): new company boards, monthly from Common Crawl and community lists,
//     added without a new version of the app;
//   - the vocabulary (starter/vocab.json): words that mark new kinds of computing work, for the same reason;
//   - a notice when a new version of the app itself is out, with the link to download it.
// Only public files of the project are read, over HTTPS, at most once a day each. Nothing is sent about you.
import { getJson } from './util.mjs';
import { githubClient } from './github.mjs';

export const REPO = 'FalconFuryX77/Lookout';
const RAW = `https://raw.githubusercontent.com/${REPO}/main/`;

/** The project's current board list, or null when it has not changed since the last check. */
export async function fetchBoardList() {
  const { data, changed } = await getJson(`${RAW}starter/sources.json`, { timeout: 60000 });
  if (!changed) return null;
  if (!data || data.lookout !== 'sources' || !Array.isArray(data.boards)) throw new Error('the board list on GitHub is not a Lookout sources file');
  return data;
}

/** Extra vocabulary, or null when unchanged: { version, computingTitleWords: [...] }. */
export async function fetchVocab() {
  const { data, changed } = await getJson(`${RAW}starter/vocab.json`, { timeout: 30000 });
  if (!changed) return null;
  if (!data || data.lookout !== 'vocab') throw new Error('the vocabulary on GitHub is not a Lookout vocabulary file');
  return data;
}

/**
 * Why a check failed, as a short phrase for the Updates card ("Could not check for updates: <this>"). The repository
 * may be private, moved or out of reach; the app then keeps using the lists that came with it.
 */
export function whyFailed(e) {
  const status = Number(e?.status) || Number(String(e?.message || '').match(/\b(?:HTTP|answered) (\d{3})\b/)?.[1]) || 0;
  const code = e?.cause?.code || e?.code || '';
  if (e?.rateLimited || status === 429) return 'GitHub’s hourly limit is used up';
  if (status === 404) return 'the project’s files were not found on GitHub (404)';
  if (status === 401 || status === 403) return `GitHub refused the request (${status})`;
  if (status) return `GitHub answered ${status}`;
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError' || /too long|timed? ?out/i.test(e?.message || '') || /TIMEOUT/.test(code)) return 'GitHub did not answer in time';
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ENETUNREACH|EHOSTUNREACH|UND_ERR/.test(code) || /fetch failed|could not reach|offline/i.test(e?.message || '')) return 'no connection to GitHub';
  if (e instanceof SyntaxError || /not a Lookout/.test(e?.message || '')) return 'the file on GitHub is not one Lookout can read';
  return String(e?.message || e || 'unknown reason').slice(0, 80);
}

const parts = v => String(v || '').replace(/^v/i, '').split(/[.-]/).map(x => Number.parseInt(x, 10) || 0);
/** Is version a newer than version b? ("2.10.0" > "2.9.3") */
export function newer(a, b) { const x = parts(a), y = parts(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; }

/**
 * The latest published release: { version, name, url, notes, publishedAt, assets }. Throws when there is none to read:
 * GitHub answers 404 both for a private repository and for one with no release yet.
 */
export async function latestRelease() {
  const r = await githubClient().api(`/repos/${REPO}/releases/latest`);
  if (!r?.tag_name) throw Object.assign(new Error('no published release found'), { status: r === null ? 404 : 0 });
  return { version: r.tag_name.replace(/^v/i, ''), name: r.name || r.tag_name, url: r.html_url, notes: String(r.body || '').slice(0, 4000), publishedAt: r.published_at, assets: (r.assets || []).map(a => ({ name: a.name, url: a.browser_download_url, size: a.size })) };
}
