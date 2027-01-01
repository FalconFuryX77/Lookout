// What Lookout's extension does in a page by itself, for an application the person asked for (autoapply.js): attach the
// CV, press the form's one Submit (or Next) button, read what the page said afterwards, press a posting's one Apply
// button, and show a slim line at the top of the page saying what it is doing. Injected like autofill.js, so it must
// stay self-contained: no imports, no outside variables. It works on the fields autofill.js's formAgent last read in the
// same frame (window.__lookoutForm).
//
//   formHands('attach',   { key, name, type, b64 })   put a file into a file box (the CV PDF), and check it took
//   formHands('submit',   { system })                 press the form's single submit control; never anything else
//   formHands('outcome',  { before, sent })           after a press: a confirmation (`sent`: how other languages say it),
//                                                     error messages, or still the form
//   formHands('applyLink')                            on a posting page, press its single "Apply" link or button
//   formHands('checkDone')                            whether a check inside the form has been completed (its token is set)
//   formHands('banner',   { text, tone })             the line at the top of the page; { text: '' } removes it
//   formHands('pressId',  { id, allowSubmit })        the person's agent presses a button by formAgent('read')'s id (1.7.0)
//   formHands('watch',    { ms })                   ask the extension to look again every few seconds (a sign-in or
//                                                     check the person is doing); 'unwatch' stops it
//
// It never types into a password or code box, never touches a CAPTCHA or bot check, never ticks an agreement.
export async function formHands(cmd, arg = {}) {
  const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();
  const norm = s => clean(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[ßæøłœđ]/g, c => ({ ß: 'ss', æ: 'ae', ø: 'o', ł: 'l', œ: 'oe', đ: 'd' })[c]).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const shown = el => { if (!el || !el.isConnected) return false; const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; try { if (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true, checkVisibilityCSS: true })) return false; } catch { } return true; };
  const textOf = el => clean(el?.innerText ?? el?.textContent ?? '');
  const OFF = '.g-recaptcha, .h-captcha, .cf-turnstile, [data-sitekey], [id*="captcha" i], [class*="captcha" i], #onetrust-consent-sdk, [id*="cookie" i], [class*="cookie" i], #lookout-banner';
  const off = el => { try { return !!el.closest(OFF); } catch { return false; } };
  const W = window.__lookoutHands || (window.__lookoutHands = { watch: null });

  // the code the form is being sent with, remembered on this page only: if its box is still here afterwards, the code was
  // refused and it is the person's turn again (autofill.js codeTyped)
  const noteCode = () => { const S = window.__lookoutForm; if (S) S.codeSent = (S.fields || []).filter(f => f.kind === 'otp').map(f => String(f.el?.value || '').trim()).join(''); };

  if (cmd === 'attach') {
    const S = window.__lookoutForm; const f = arg.id !== undefined ? { el: S?.idEl?.get(String(arg.id)) } : S?.fields?.[Number(arg.key)];
    const el = f?.el; if (!el || el.tagName !== 'INPUT' || el.type !== 'file' || !el.isConnected) return { ok: false, why: 'the file box is gone' };
    if (arg.id !== undefined && el.files && el.files.length && arg.replace) { try { el.value = ''; } catch { } }
    if (el.files && el.files.length) return { ok: true, n: el.files.length, name: el.files[0].name, already: true };
    try {
      const bin = atob(String(arg.b64 || '')); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const file = new File([bytes], String(arg.name || 'CV.pdf'), { type: String(arg.type || 'application/pdf') });
      const dt = new DataTransfer(); dt.items.add(file);
      el.files = dt.files;
      el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      return { ok: el.files.length === 1, n: el.files.length, name: el.files[0]?.name || '' };
    } catch (e) { return { ok: false, why: String(e?.message || e).slice(0, 160) }; }
  }

  // ---- the submit control: the careers system's own, or the one plain submit button of the form with the fields
  const SYS = {
    greenhouse: '#submit_app, #application-form button[type=submit], #application_form [type=submit], button.application--submit',
    lever: '#btn-submit, [data-qa="btn-submit"], button.template-btn-submit',
    ashby: '.ashby-application-form-submit-button, button[class*="ashby-application-form-submit" i]',
    workday: '[data-automation-id="pageFooterNextButton"], [data-automation-id="bottom-navigation-next-button"]',
  };
  const SUBMIT_WORDS = /^(submit|submit (my |your )?application|send( my)? application|apply|apply now|apply for (this|the) (job|position|role)|send|complete( my)? application|finish( and submit)?|review and submit)$/;
  const NEXT_WORDS = /^(next|continue|save and continue|save continue|next step|continue to next step)$/;
  const NEVER = /cancel|back|previous|draft|sign ?in|log ?in|sign ?up|register|create (an )?account|linkedin|indeed|google|delete|withdraw|remove|upload|attach|save for later/;
  const labelOf = el => norm(el.tagName === 'INPUT' ? el.value || el.getAttribute('aria-label') : textOf(el) || el.getAttribute('aria-label') || el.value);
  const fieldsIn = root => [...root.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]), select, textarea')].filter(x => shown(x) || x.type === 'file').length;
  const snapshot = () => {
    const errs = errorTexts();
    const sig = [...document.querySelectorAll('input:not([type=hidden]), select, textarea')].filter(shown).map(x => `${x.name || x.id || x.type}`).join('|').slice(0, 2000);
    return { url: location.href, text: norm(document.body?.innerText || '').slice(0, 20000), errors: errs, sig, fields: fieldsIn(document) };
  };
  if (cmd === 'submit') {
    const sys = SYS[arg.system] || ''; let cands = []; let kind = 'submit';
    if (sys) cands = [...document.querySelectorAll(sys)].filter(b => shown(b) && !off(b));
    if (!cands.length) {
      const forms = [...document.querySelectorAll('form')].filter(f => fieldsIn(f) >= 3);
      const scope = forms.length === 1 ? forms[0] : forms.length ? null : document;
      if (!scope) return { clicked: false, why: 'more than one form on this page could be the application' };
      // a button that says it sends (or goes to the next step), and nothing else
      cands = [...scope.querySelectorAll('button, input[type=submit], [role=button]')].filter(b => shown(b) && !off(b) && (SUBMIT_WORDS.test(labelOf(b)) || NEXT_WORDS.test(labelOf(b))));
    }
    cands = [...new Set(cands)].filter(b => !NEVER.test(labelOf(b)));
    const sub = cands.filter(b => SUBMIT_WORDS.test(labelOf(b)) || (arg.system && arg.system !== 'workday' && !NEXT_WORDS.test(labelOf(b))));
    const next = cands.filter(b => NEXT_WORDS.test(labelOf(b)) || (arg.system === 'workday' && !SUBMIT_WORDS.test(labelOf(b))));
    let pick = null;
    if (sub.length === 1) pick = sub[0];
    else if (!sub.length && next.length === 1) { pick = next[0]; kind = 'next'; }
    if (!pick) return { clicked: false, why: cands.length ? 'more than one button on this form could send it' : 'no Submit button was found on this form', n: cands.length };
    if (pick.disabled || pick.getAttribute('aria-disabled') === 'true') return { clicked: false, why: 'the form’s Submit button is greyed out: something on the form is still missing' };
    const before = snapshot(); const label = clean(pick.tagName === 'INPUT' ? pick.value : textOf(pick)).slice(0, 80);
    try { pick.scrollIntoView({ block: 'center' }); } catch { }
    noteCode(); pick.click();
    return { clicked: true, kind, label, before };
  }

  // ---- the person's agent presses a button by the id formAgent('read') gave it (autoapply.js, src/formhands.mjs). The
  // kinds are worked out again here, with the same words as formAgent's, so the extension itself holds the limits: never
  // a sign-in, sign-up, agreement, cookie or bot-check button, and Submit only when allowSubmit (Apply for me).
  if (cmd === 'pressId') {
    const el = window.__lookoutForm?.idEl?.get(String(arg.id));
    if (!el || !el.isConnected || !shown(el)) return { pressed: false, why: 'That button is not on the page now. Read the form again.' };
    if (off(el)) return { pressed: false, why: 'That button belongs to a bot check or a cookie notice. Lookout never touches those: the person does this part.' };
    const t = labelOf(el);
    const BLOCK = /sign ?in|log ?in|sign ?up|register|create (an )?account|forgot|password|agree|accept|consent|cookie|delete|withdraw|remove|linkedin|indeed|google|facebook|apple|github|pay\b|purchase|buy|subscribe|log ?out|sign ?out|verify|captcha|human/;
    const SUB = /^(submit|submit (my |your |the )?application|send( my| the)? application|apply|apply now|apply for (this|the) (job|position|role)|send|complete( my)? application|finish|finish and submit|review and submit|submit and finish|confirm and submit|submit now)$/;
    const NXT = /^(next|continue|save and continue|save continue|next step|continue to next step|proceed|review|review application|save and next|next page|continue to review)$/;
    // what the reader makes of it, which also knows the buttons of other languages (vocab-langs.js)
    const read = window.__lookoutForm?.kindOfButton?.(el);
    if (BLOCK.test(t) || read === 'blocked') return { pressed: false, why: `Lookout never presses "${clean(t).slice(0, 60)}": signing in or up, agreeing to something, cookies and bot checks are the person's.` };
    const kind = SUB.test(t) || read === 'submit' ? 'submit' : NXT.test(t) ? 'next' : el.closest('form') && (el.type === 'submit' || el.getAttribute('type') === 'submit') ? 'submit' : 'other';
    if (kind === 'submit' && !arg.allowSubmit) return { pressed: false, kind, why: arg.whyNot || 'Ask me first is on: the person presses Submit. Fill everything else, then call form_finish with result "filled".' };
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return { pressed: false, kind, why: 'The button is greyed out: something on the form is still missing. Read the form again for errors.' };
    const before = snapshot(); const label = clean(el.tagName === 'INPUT' ? el.value : textOf(el)).slice(0, 80);
    try { el.scrollIntoView({ block: 'center' }); } catch { }
    if (kind === 'submit') noteCode();
    el.click();
    return { pressed: true, kind, label, before };
  }

  // ---- what the page says after the press
  function errorTexts() {
    const out = new Set();
    for (const el of document.querySelectorAll('[role="alert"], .error, .errors, .error-message, .field-error, .invalid-feedback, .application--error, [data-automation-id="errorMessage"], [class*="error" i]:not(input):not(select):not(textarea):not(form):not(body)')) {
      if (!shown(el) || off(el)) continue; const t = textOf(el); if (t && t.length >= 3 && t.length <= 300) out.add(t);
    }
    for (const el of document.querySelectorAll('[aria-invalid="true"]')) { if (!shown(el)) continue; const lab = el.labels?.[0] ? textOf(el.labels[0]) : el.getAttribute('aria-label') || el.name || ''; if (lab) out.add(`${clean(lab).replace(/[*✱]/g, '').trim()}: needs an answer`); }
    return [...out].slice(0, 12);
  }
  const SENT_TEXT = /thank(s| you)( so much)? for (applying|your application|submitting|your interest)|application (has been |was |is )?(successfully )?(received|submitted|sent|complete|completed)|we( ve| have) received your application|successfully (submitted|applied|sent)|your application (is|was) (in|on its way)|you ve applied|you have applied|application submitted/;
  const SENT_URL = /\/(thanks|thank-you|thankyou|confirmation|confirmed|submitted|success|application-submitted|applied)(\/|$|\?|#)/i;
  if (cmd === 'outcome') {
    const b = arg.before || { url: '', text: '', errors: [], sig: '', fields: 0 };
    const now = snapshot();
    // only words that were not on the page before the press count (a posting's own "thank you for your interest" does not)
    const newText = b.text && now.text.includes(b.text) ? now.text.replace(b.text, ' ') : now.text;
    const said = (newText.match(SENT_TEXT) || (arg.sent ? newText.match(new RegExp(arg.sent, 'u')) : null) || [])[0] || '';
    const fresh = !!said && !(b.text && b.text.includes(said) && now.url === b.url);
    const formGone = now.fields < 2;
    const urlSays = now.url !== b.url && SENT_URL.test(new URL(now.url).pathname + '/');
    // native validation: a required box the browser itself would not let through
    const invalid = [];
    for (const f of document.querySelectorAll('form')) { try { for (const el of f.querySelectorAll('input, select, textarea')) { if (el.willValidate && !el.checkValidity() && shown(el)) invalid.push(`${clean(el.labels?.[0]?.textContent || el.getAttribute('aria-label') || el.name || 'A box').replace(/[*✱]/g, '').trim()}: ${clean(el.validationMessage) || 'needs an answer'}`); } } catch { } }
    const errors = [...new Set([...now.errors.filter(e => !(b.errors || []).includes(e)), ...invalid])].slice(0, 12);
    return { sent: !!(fresh && (formGone || !errors.length)) || (urlSays && formGone), said: said || (urlSays ? 'the page moved to a confirmation address' : ''), errors, changed: now.sig !== b.sig || now.url !== b.url, url: now.url, fields: now.fields, sig: now.sig };
  }

  if (cmd === 'applyLink') {
    const APPLY = /^(apply|apply now|apply here|apply for (this|the) (job|position|role)|apply to (this )?(job|position|role)|start (your |my )?application|i m interested|apply for this job online)$/;
    const here = location.hostname.replace(/^www\./, '');
    const cands = [...document.querySelectorAll('a, button, [role=button], input[type=button]')].filter(el => shown(el) && !off(el) && APPLY.test(labelOf(el))).filter(el => {
      if (el.tagName !== 'A') return true; const h = el.getAttribute('href') || ''; if (!h || h.startsWith('#')) return true;
      try { const u = new URL(h, location.href); const th = u.hostname.replace(/^www\./, ''); return u.protocol.startsWith('http') && (th === here || th.endsWith('.' + here.split('.').slice(-2).join('.'))); } catch { return false; }
    });
    // the same link twice (a sticky header and the body) counts once when both lead to the same place
    const where = el => el.tagName === 'A' ? (() => { try { return new URL(el.getAttribute('href') || '', location.href).href; } catch { return ''; } })() : '';
    const uniq = [...new Map(cands.map(el => [where(el) || el, el])).values()];
    if (uniq.length !== 1) return { clicked: false, n: uniq.length };
    try { uniq[0].scrollIntoView({ block: 'center' }); } catch { }
    uniq[0].click(); return { clicked: true, label: clean(textOf(uniq[0])).slice(0, 80) };
  }

  if (cmd === 'checkDone') {
    const tokens = [...document.querySelectorAll('[name="g-recaptcha-response"], [name="h-captcha-response"], [name="cf-turnstile-response"]')];
    return { done: tokens.length > 0 && tokens.some(t => String(t.value || '').length > 20) };
  }

  if (cmd === 'banner') {
    let bar = document.getElementById('lookout-banner');
    if (!arg.text) { bar?.remove(); return { shown: false }; }
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'lookout-banner'; bar.setAttribute('role', 'status');
      // in the page's normal flow, at the very top: it moves the page down a little and never covers a field
      bar.style.cssText = 'all:initial;display:flex;align-items:center;gap:10px;box-sizing:border-box;width:100%;position:relative;padding:9px 16px;font:14px/1.4 "Segoe UI",system-ui,sans-serif;background:#18241b;color:#ece8da;border-bottom:2px solid #a6dcae';
      document.body.prepend(bar);
    }
    bar.style.borderBottomColor = arg.tone === 'warn' ? '#ff7a45' : '#a6dcae';
    bar.textContent = '';
    const b = document.createElement('b'); b.textContent = 'Lookout'; b.style.cssText = 'all:initial;font:600 14px/1.4 Georgia,serif;color:#a6dcae';
    const s = document.createElement('span'); s.textContent = String(arg.text).slice(0, 400); s.style.cssText = 'all:initial;font:14px/1.4 "Segoe UI",system-ui,sans-serif;color:#ece8da';
    bar.append(b, s);
    return { shown: true };
  }

  if (cmd === 'watch') {
    if (W.watch) clearInterval(W.watch);
    const until = Date.now() + Math.min(Number(arg.ms) || 30 * 60e3, 30 * 60e3);
    W.watch = setInterval(() => { if (Date.now() > until) { clearInterval(W.watch); W.watch = null; return; } try { chrome.runtime.sendMessage({ lookout: 'recheck' }); } catch { clearInterval(W.watch); W.watch = null; } }, Math.max(1000, Number(arg.every) || 4000));
    return { watching: true };
  }
  if (cmd === 'unwatch') { if (W.watch) clearInterval(W.watch); W.watch = null; return { watching: false }; }
  return { error: 'unknown command' };
}
