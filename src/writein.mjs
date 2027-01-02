// Which language a cover letter and the free answers on a form are written in (RULES.md R-4.5-14): the posting's own,
// when the person knows it, and otherwise one they do know. Nobody is made to look as if they speak a language they do
// not. The CV is not translated: every line of it is checked word by word against the person's own profile (src/cv.mjs).
import { textLanguage } from '../public/languages.mjs';
import { postingLanguage } from './posting.mjs';

const list = a => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
// told apart by a handful of words only, so a short text in one may be read as the other
const NEAR = [['Danish', 'Norwegian'], ['Czech', 'Slovak']];
/** The languages a person can be shown to know: those on the profile, and the one the profile itself is written in. */
export function known(P = {}, profile = {}) {
  const own = textLanguage([profile.pitch, ...(profile.experience || []), ...(profile.projects || []), ...(profile.education || [])].filter(Boolean).join('\n'));
  const listed = P.langAssumed ? [] : P.languages || [];
  const all = [...new Set([...listed, ...(own ? [own] : [])])];
  return all.length ? all : ['English'];
}
/** { language, why } for one role. `job` may be null (a form that is no role in Lookout). */
export function writeIn(job, P = {}, profile = {}) {
  const mine = known(P, profile); const wl = (job && postingLanguage(job)) || ''; const posting = wl || 'English';
  const language = mine.includes(posting) ? posting : mine.includes('English') ? 'English' : mine[0];
  const why = language === posting ? (wl ? `The posting is in ${wl}, which the person knows.` : 'The posting is in English.')
    : `The posting is in ${posting}, which is not among the person's languages (${list(mine)}): never write in it.`;
  return { language, why: `${why} This is for the cover letter and for free answers, also when a form asks in another language. Keep the CV in the language of the profile's own entries: Lookout checks each line against them, so a translated line is left out.` };
}
/** Why a text the agent wrote may not be kept: it is in a language the person does not list. '' when it may. */
export function notTheirs(text, P = {}, profile = {}) {
  const l = textLanguage(text); if (!l) return '';
  const mine = known(P, profile); if (mine.includes(l) || NEAR.some(n => n.includes(l) && n.some(x => mine.includes(x)))) return '';
  return `This is written in ${l}, which is not among the person's languages (${list(mine)}). Write it in ${mine.includes('English') ? 'English' : mine[0]}. If they do know ${l}, it belongs in their languages on the profile first.`;
}
