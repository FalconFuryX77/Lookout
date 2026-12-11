// The AI provider layer: one question in, checked JSON out. Gemini is the one provider today; another would be one
// more object with the same two methods (generate, check).
//
// Everything that keeps a key safe and a bill small lives here, not in the callers:
//  - the key goes in a request header, never in an address (addresses end up in logs), and never in an error message;
//  - a daily budget of requests, so a loop that goes wrong cannot spend the key's quota;
//  - a usage count per day (requests, tokens in, tokens out), kept with the rest of the data;
//  - a cache by the hash of the whole question, so the same question is never asked twice;
//  - the answer must parse as JSON and pass the caller's check: one retry, then an error, never a guess;
//  - polite backoff on 429 and 5xx, and a gap between requests;
//  - in test mode (LOOKOUT_OFFLINE=1) no request can be made at all.
//
// Request shape from Google's reference (read 2026-12-10):
//   POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent   (ai.google.dev/api/generate-content)
//   header x-goog-api-key                                                                   (ai.google.dev/gemini-api/docs/api-key)
//   generationConfig.responseMimeType 'application/json' + responseJsonSchema                (ai.google.dev/api/generate-content)
//   usageMetadata.promptTokenCount / candidatesTokenCount / thoughtsTokenCount               (ai.google.dev/api/generate-content)
//   GET .../v1beta/models/{model} for the key check: no generation, nothing of yours sent   (ai.google.dev/api/models)
import crypto from 'node:crypto';

export const GEMINI_HOST = 'https://generativelanguage.googleapis.com';
// Stable ids on Google's models page (2026-12-10). The first is the default: the page calls it the most
// cost-effective 3.5 model, and its paid price is the lowest of the stable Flash-Lite ids read verbatim.
export const GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash'];
export const DEFAULT_MODEL = GEMINI_MODELS[0];
export const DEFAULT_BUDGET = 200;          // requests a day (a company's reputation look-up is one)
const MODEL_ID = /^[a-z0-9][a-z0-9.-]{2,60}$/;   // the model goes into the request path: nothing else may
export const validModel = m => MODEL_ID.test(String(m || ''));

export class AiError extends Error {
  /** kind: offline | nokey | budget | auth | quota | rate | server | request | model | payment | blocked | bad-output | timeout | network */
  constructor(kind, message, extra = {}) { super(message); this.kind = kind; Object.assign(this, extra); }
}
const RETRY = new Set(['rate', 'server', 'timeout', 'network']);
export const testMode = () => process.env.LOOKOUT_OFFLINE === '1';
const scrubKey = (s, key) => key ? String(s).split(key).join('[key]') : String(s);
export const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const sha = s => crypto.createHash('sha256').update(String(s)).digest('base64url').slice(0, 32);

/**
 * Gemini. `fetchImpl` is the scanner's guarded fetch (src/netguard.mjs). Redirects are refused outright: the
 * guard strips Authorization and Cookie on a cross-site hop, but not x-goog-api-key, so no hop is followed at all.
 */
export function geminiProvider({ key, model = DEFAULT_MODEL, fetchImpl = globalThis.fetch, timeoutMs = 45000 } = {}) {
  if (!validModel(model)) throw new AiError('model', 'That model name is not one Gemini uses.');
  const call = async (path, init) => {
    if (testMode()) throw new AiError('offline', 'Test mode (LOOKOUT_OFFLINE=1): Lookout makes no calls to Google.');
    if (!key) throw new AiError('nokey', 'No Gemini key is set.');
    let r;
    try { r = await fetchImpl(GEMINI_HOST + path, { ...init, redirect: 'error', signal: AbortSignal.timeout(timeoutMs), headers: { 'content-type': 'application/json', 'x-goog-api-key': key } }); }
    catch (e) { const t = e?.name === 'TimeoutError' || e?.name === 'AbortError'; throw new AiError(t ? 'timeout' : 'network', t ? `Gemini did not answer within ${Math.round(timeoutMs / 1000)} s.` : `Could not reach Gemini (${scrubKey(e?.message || e, key)}).`); }
    const text = await r.text().catch(() => '');
    let body = null; try { body = text ? JSON.parse(text) : null; } catch { }
    if (!r.ok) {
      // error body: { error: { code, message, status? } } (ai.google.dev/gemini-api/docs/api-errors)
      const msg = scrubKey(body?.error?.message || text.slice(0, 200) || r.statusText, key);
      const code = String(body?.error?.status || body?.error?.code || '');
      const kind = r.status === 429 ? (/quota_exceeded|per day|daily/i.test(`${code} ${msg}`) ? 'quota' : 'rate')
        : r.status === 401 || r.status === 403 ? 'auth' : r.status === 402 ? 'payment' : r.status === 404 ? 'model'
        : r.status === 408 || r.status >= 500 ? 'server' : 'request';
      throw new AiError(kind, `Gemini ${r.status}: ${msg}`, { status: r.status });
    }
    return body || {};
  };
  return {
    name: 'gemini', model,
    /** One generateContent request. Returns { text, usage: { input, output }, modelVersion, finish }. */
    async generate({ system, user, schema, maxOutputTokens = 4096 }) {
      const body = await call(`/v1beta/models/${model}:generateContent`, { method: 'POST', body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { responseMimeType: 'application/json', ...(schema ? { responseJsonSchema: schema } : {}), maxOutputTokens, temperature: 0 },
      }) });
      if (body.promptFeedback?.blockReason) throw new AiError('blocked', `Gemini refused the request (${body.promptFeedback.blockReason}).`);
      const c = body.candidates?.[0]; const u = body.usageMetadata || {};
      // thinking tokens are billed as output (ai.google.dev/gemini-api/docs/pricing)
      const usage = { input: u.promptTokenCount || 0, output: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) };
      const text = (c?.content?.parts || []).filter(p => !p.thought && typeof p.text === 'string').map(p => p.text).join('');
      return { text, usage, modelVersion: body.modelVersion || model, finish: c?.finishReason || '' };
    },
    /**
     * One generateContent request with Google Search turned on (the "google_search" tool), for a company's reputation.
     * UNTESTED AGAINST THE LIVE SERVICE: written from Google's docs (read 2026-12-10), never run with a real key here.
     *  - Google Search is not on the free tier for current models (paid: 5,000 searches a month free, then $14 per 1,000).
     *    A refusal that reads like that is AiError('nosearch'), so the window can say a free key cannot search the web.
     *  - Whether the search tool can be combined with a JSON response schema is not confirmed, so no schema is asked for:
     *    the answer is asked for as JSON in the text, and the caller parses it defensively.
     *  - The pages Google's search used come from candidates[0].groundingMetadata.groundingChunks[].web { uri, title }
     *    when present. Those addresses may be Google's own redirect links rather than the pages themselves.
     * Returns { text, usage, modelVersion, finish, sources: [{ uri, title }] }.
     */
    async search({ system, user, maxOutputTokens = 8192 }) {
      let body;
      try {
        body = await call(`/v1beta/models/${model}:generateContent`, { method: 'POST', body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          tools: [{ google_search: {} }],
          generationConfig: { maxOutputTokens, temperature: 0 },
        }) });
      } catch (e) {
        if (e instanceof AiError && ['request', 'auth', 'quota', 'rate', 'payment'].includes(e.kind) && /free[ _-]?tier|billing|not (?:available|supported|enabled)|google[_ ]search|grounding|limit: ?0\b/i.test(e.message))
          throw new AiError('nosearch', e.message, { status: e.status });
        throw e;
      }
      if (body.promptFeedback?.blockReason) throw new AiError('blocked', `Gemini refused the request (${body.promptFeedback.blockReason}).`);
      const c = body.candidates?.[0]; const u = body.usageMetadata || {};
      const text = (c?.content?.parts || []).filter(p => !p.thought && typeof p.text === 'string').map(p => p.text).join('');
      const sources = (c?.groundingMetadata?.groundingChunks || []).map(g => g?.web).filter(w => w && typeof w.uri === 'string').map(w => ({ uri: w.uri, title: String(w.title || '') }));
      return { text, usage: { input: u.promptTokenCount || 0, output: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) }, modelVersion: body.modelVersion || model, finish: c?.finishReason || '', sources };
    },
    /** Is the key accepted, and does the model exist? A models.get request: no generation, nothing of yours is sent. */
    async check() { const m = await call(`/v1beta/models/${model}`, { method: 'GET' }); return { model: String(m.name || model).replace(/^models\//, ''), displayName: m.displayName || '', inputTokenLimit: m.inputTokenLimit || null, outputTokenLimit: m.outputTokenLimit || null }; },
  };
}

/**
 * The client the rest of Lookout uses.
 *   config()  -> { key, model, budget }   read on every call, so a change in Settings applies at once
 *   ledger    -> { usage: {day: {...}}, cache: {hash: {...}} }   objects kept in the saved state
 *   provider  -> optional: a fixed provider (tests inject a fake one); otherwise Gemini is built from config()
 */
// searchProvider: optional, tests only: answers searchAsk alone (the fit engine still sees no AI), so the window's
// reputation states can be shown without any request leaving the computer.
export function makeAi({ config, ledger, provider = null, searchProvider = null, makeProvider = geminiProvider, offline = testMode(), onChange = () => { }, sleep = ms => new Promise(r => setTimeout(r, ms)), minGapMs = 4000, now = Date.now, cacheMax = 3000 } = {}) {
  let lastAt = 0, chain = Promise.resolve(); const state = { lastError: null, lastErrorAt: null, lastOkAt: null };
  const today = () => { const k = dayKey(now()); ledger.usage[k] ||= { calls: 0, input: 0, output: 0, cached: 0, errors: 0, checks: 0 }; return ledger.usage[k]; };
  const trimDays = () => { const days = Object.keys(ledger.usage).sort(); for (const d of days.slice(0, Math.max(0, days.length - 30))) delete ledger.usage[d]; };
  const cfg = () => { const c = config() || {}; return { key: String(c.key || ''), model: validModel(c.model) ? c.model : DEFAULT_MODEL, budget: Number.isFinite(Number(c.budget)) && c.budget !== '' && c.budget !== null ? Math.max(0, Math.floor(Number(c.budget))) : DEFAULT_BUDGET }; };
  const providerFor = c => provider || makeProvider({ key: c.key, model: c.model });
  const fail = e => { state.lastError = e.message; state.lastErrorAt = new Date(now()).toISOString(); if (e.kind !== 'budget') today().errors++; onChange(); return e; };
  /** Why no AI is connected ('' when one is): test mode, or no key. The day's limit does not count here. */
  function notConnected() {
    const c = cfg();
    if (offline && !provider) return 'Test mode: no AI calls are made.';
    if (!c.key && !provider) return 'No Gemini key is set.';
    return '';
  }
  /** Why AI cannot be used right now, or '' when it can. Never makes a request. */
  function unavailable() {
    const c = cfg(); const off = notConnected(); if (off) return off;
    if (today().calls >= c.budget) return `Today's limit of ${c.budget} AI requests is used up.`;
    return '';
  }
  // One request at a time, a few seconds apart: the free tier counts requests per minute.
  const serial = fn => { const p = chain.then(fn, fn); chain = p.catch(() => { }); return p; };
  async function once(c, req) {
    const u = today();
    if (u.calls >= c.budget) throw new AiError('budget', `Today's limit of ${c.budget} AI requests is used up. It starts again tomorrow.`);
    const wait = lastAt + minGapMs - now(); if (wait > 0) await sleep(wait);
    lastAt = now(); u.calls++; onChange();
    const r = req.search ? await (searchProvider || providerFor(c)).search(req) : await providerFor(c).generate(req);
    u.input += r.usage?.input || 0; u.output += r.usage?.output || 0; onChange();
    return r;
  }
  /**
   * Ask once (or answer from the cache). `validate(data)` returns an error string or '' and may tidy `data`.
   * Malformed output is asked again once; a second failure is an AiError('bad-output'). Throws AiError otherwise.
   */
  // cache: false for a question whose answer must never be kept (a cached answer is saved with the rest of the data).
  function ask({ purpose = 'ask', system, user, schema, validate = () => '', maxOutputTokens, cache = true }) {
    return serial(async () => {
      const c = cfg();
      if (offline && !provider) throw fail(new AiError('offline', 'Test mode (LOOKOUT_OFFLINE=1): Lookout makes no AI calls.'));
      if (!c.key && !provider) throw fail(new AiError('nokey', 'No Gemini key is set.'));
      const h = sha(JSON.stringify([c.model, system, user, schema]));
      const hit = cache && Object.hasOwn(ledger.cache, h) ? ledger.cache[h] : null;
      if (hit) { today().cached++; hit.used = new Date(now()).toISOString(); onChange(); return { data: structuredClone(hit.data), cached: true, model: hit.model }; }
      let lastBad = '';
      for (let shape = 0; shape < 2; shape++) {           // malformed output: asked once more, then given up
        let r;
        for (let attempt = 0; ; attempt++) {              // 429 / 5xx / timeout: back off 1 s, 2 s (+ jitter), then give up
          try { r = await once(c, { system, user, schema, maxOutputTokens }); break; }
          catch (e) {
            const err = e instanceof AiError ? e : new AiError('network', String(e?.message || e));
            if (!RETRY.has(err.kind) || attempt >= 2) throw fail(err);
            await sleep(1000 * 2 ** attempt + Math.floor(Math.random() * 400));
          }
        }
        let data = null, why = '';
        if (r.finish && !['STOP', 'FINISH_REASON_UNSPECIFIED'].includes(r.finish)) why = `the answer stopped early (${r.finish})`;
        else { try { data = JSON.parse(r.text); } catch { why = 'the answer was not JSON'; } }
        if (!why) why = validate(data) || '';
        if (!why) {
          if (cache) ledger.cache[h] = { at: new Date(now()).toISOString(), used: new Date(now()).toISOString(), purpose, model: r.modelVersion || c.model, data };
          const keys = Object.keys(ledger.cache); if (keys.length > cacheMax) { keys.sort((a, b) => String(ledger.cache[a].used).localeCompare(String(ledger.cache[b].used))); for (const k of keys.slice(0, keys.length - cacheMax)) delete ledger.cache[k]; }
          trimDays(); state.lastOkAt = new Date(now()).toISOString(); state.lastError = null; onChange();
          return { data: structuredClone(data), cached: false, model: r.modelVersion || c.model };
        }
        lastBad = why;
      }
      throw fail(new AiError('bad-output', `Gemini's answer did not have the expected shape twice in a row (${lastBad}).`));
    });
  }
  /**
   * A company's reputation, with Google Search on (provider.search). Counted against the daily limit like any request;
   * never cached (looking up again should read the web again); a 429 or 5xx is tried once more. Returns
   * { text, sources, model }; the caller parses the text. UNTESTED AGAINST THE LIVE SERVICE (see geminiProvider.search).
   */
  function searchAsk({ purpose = 'search', system, user, maxOutputTokens }) {
    return serial(async () => {
      const c = cfg();
      if (offline && !provider && !searchProvider) throw fail(new AiError('offline', 'Test mode (LOOKOUT_OFFLINE=1): Lookout makes no AI calls.'));
      if (!c.key && !provider && !searchProvider) throw fail(new AiError('nokey', 'No Gemini key is set.'));
      let r;
      for (let attempt = 0; ; attempt++) {
        try { r = await once(c, { system, user, maxOutputTokens, search: true }); break; }
        catch (e) {
          const err = e instanceof AiError ? e : new AiError('network', String(e?.message || e));
          if (!RETRY.has(err.kind) || attempt >= 1) throw fail(err);
          await sleep(1500 + Math.floor(Math.random() * 400));
        }
      }
      if (r.finish && !['STOP', 'FINISH_REASON_UNSPECIFIED'].includes(r.finish)) throw fail(new AiError('bad-output', `Gemini's answer stopped early (${r.finish}).`));
      state.lastOkAt = new Date(now()).toISOString(); state.lastError = null; trimDays(); onChange();
      return { text: r.text || '', sources: r.sources || [], model: r.modelVersion || c.model, purpose };
    });
  }
  /** The key check: one models.get request. Counted apart from the budget (it generates nothing). */
  async function check() {
    const c = cfg();
    if (!c.key && !provider) throw new AiError('nokey', 'Set a Gemini key first.');
    if (offline && !provider) throw new AiError('offline', 'Test mode (LOOKOUT_OFFLINE=1): Lookout makes no calls to Google, so the key was not tried.');
    today().checks++; onChange();
    try { const p = providerFor(c); return p.check ? await p.check() : { model: c.model }; } catch (e) { throw fail(e instanceof AiError ? e : new AiError('network', String(e?.message || e))); }
  }
  const usage = (days = 7) => { const out = []; for (let i = 0; i < days; i++) { const k = dayKey(now() - i * 864e5); out.push({ day: k, ...(ledger.usage[k] || { calls: 0, input: 0, output: 0, cached: 0, errors: 0, checks: 0 }) }); } return out; };
  return { ask, searchAsk, check, unavailable, notConnected, usage, today, config: cfg, state };
}
