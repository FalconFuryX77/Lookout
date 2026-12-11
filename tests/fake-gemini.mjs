// A stand-in for Gemini with Google Search, for the window tests only (LOOKOUT_TEST_SEARCH, honoured only in test mode).
// It answers src/ai.mjs's searchAsk the way the real service is documented to, from made-up pages on .example sites:
//   Saffron Stack  refused as a free key is (the "free key" state, with the reason)
//   Pebblejar AI   answers after a short wait (for the "Looking up" state), as text with JSON in it plus grounding sources
//   anything else  answers at once
import { AiError } from '../src/ai.mjs';

const day = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
export default {
  name: 'fake-gemini', model: 'fake-gemini-search',
  // only a reputation look-up (search) is ever asked of it
  async generate() { throw new AiError('request', 'The stand-in answers reputation look-ups only.', { status: 400 }); },
  async search({ user }) {
    const company = (/^The company: (.+)$/m.exec(user) || [])[1] || '';
    if (/Saffron Stack/.test(company)) throw new AiError('nosearch', 'Gemini 429: Quota exceeded for metric: google_search_requests, limit: 0 (made-up free tier answer).', { status: 429 });
    if (/Pebblejar/.test(company)) await new Promise(r => setTimeout(r, 4000));
    const answer = { good: [{ text: `Staff at ${company} describe flexible hours.`, sources: [{ name: 'Example Reviews', url: 'https://reviews.example/a', date: day(60) }] }],
      bad: [{ text: 'A news report says a team was let go after a contract ended.', sources: [{ name: 'Example News', url: 'https://news.example/b', date: day(30 * 30) }] }],
      pay: [], read: [], nothingFound: false };
    return { text: 'Here is what I found:\n```json\n' + JSON.stringify(answer) + '\n```', usage: { input: 900, output: 300 }, finish: 'STOP', modelVersion: 'fake-gemini-search',
      sources: [{ uri: 'https://reviews.example/a', title: 'reviews.example' }, { uri: 'https://grounding.example/c', title: 'grounding.example' }] };
  },
};
