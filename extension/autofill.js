// The form reader and filler. Injected into the page (and into each same-origin frame of it) only when you
// open the Lookout panel or click "Fill this form", so it must stay self-contained: no imports, no outside
// variables. Everything it knows about what forms ask comes in as `arg.vocab` (vocab.js).
//
//   formAgent('scan',  { vocab })                    what the page asks, any sign-in or check in the way
//   formAgent('fill',  { vocab, values, assign })    fill what it can; `assign` ({ fieldKey: value }) overrides the
//                                                    rules for chosen fields (the seam for an AI agent later)
//   formAgent('focus', { key })                      scroll to a field and put the cursor in it
//
// What it will never do, whatever it is given: click Submit, Apply, Send, Next or Continue; press Enter; touch a
// CAPTCHA, bot check, sign-in, code prompt or cookie/consent box; tick an agreement; fill a password, code, card,
// bank or government ID field; overwrite a value you typed. Values of those sensitive fields never leave the page.
export async function formAgent(cmd, arg = {}) {
  const S = window.__lookoutForm || (window.__lookoutForm = { fields: [], filled: new WeakMap(), ever: new WeakSet(), prev: new WeakMap(), boxOf: new WeakMap(), listening: false });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();
  const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const human = s => clean(String(s ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-[\].:/]+/g, ' '));
  const host = location.hostname.replace(/^www\./, '');

  // ------------------------------------------------------------------ what forms ask (vocab.js, compiled)
  const V = arg.vocab || { kinds: [] };
  const KINDS = (V.kinds || []).map(k => ({
    ...k,
    re: Object.values(k.words || {}).flat().map(p => new RegExp(p, 'u')),
    weakRe: Object.values(k.weak || {}).flat().map(p => new RegExp(p, 'u')),
    notRe: (k.not || []).map(p => new RegExp(p, 'u')),
    optRe: k.options ? new RegExp(k.options, 'u') : null,
    // safety first: a field that looks like a password, an ID number or a personal question wins a close call
    boost: k.cls === 'never' ? 2 : k.cls === 'left' || k.cls === 'agreement' ? 1.5 : 1,
  }));
  const KIND = Object.fromEntries(KINDS.map(k => [k.key, k]));
  const clsOf = kind => KIND[kind]?.cls || (kind === 'file' ? 'file' : 'other');

  // ------------------------------------------------------------------ careers systems with stable, public markup
  // Each adds stable attribute names (id, name, data-automation-id, data-qa) and where its labels live. The
  // general matcher still does the rest; an adapter only makes the common fields certain.
  const SYSTEMS = [
    { id: 'greenhouse', name: 'Greenhouse', host: /(^|\.)greenhouse\.io$/, marker: '#grnhse_app, #application_form, form#application-form .application--questions, [id^="job_application_"]',
      attrs: [['^(job_application\\[)?first_name\\]?$', 'firstName'], ['^(job_application\\[)?last_name\\]?$', 'lastName'], ['^preferred_name$', 'preferredName'], ['^(job_application\\[)?email\\]?$', 'email'], ['^(job_application\\[)?phone\\]?$', 'phone'], ['^resume$', 'resume'], ['^cover_letter$', 'coverLetter'], ['^candidate-location$|^job_application\\[location\\]$', 'location'], ['gender', 'gender'], ['race|hispanic', 'ethnicity'], ['veteran', 'veteran'], ['disability', 'disability']],
      container: '.field-wrapper, .field', labelIn: '.label, label, legend',
      special: el => el.closest?.('fieldset.phone-input') && /country/i.test(el.id || '') ? 'phoneCountryCode' : '' },
    { id: 'lever', name: 'Lever', host: /(^|\.)lever\.co$/, marker: 'form#application-form .application-question, .application-form .application-label',
      attrs: [['^name$', 'fullName'], ['^email$', 'email'], ['^phone$', 'phone'], ['^org$', 'currentCompany'], ['^location$', 'location'], ['^urls\\[linkedin\\]$', 'linkedin'], ['^urls\\[github\\]$', 'github'], ['^urls\\[portfolio\\]$', 'portfolio'], ['^urls\\[(twitter|other)\\]$', 'otherLink'], ['^resume$', 'resume'], ['^comments$', 'whyCompany'], ['^eeo\\[gender\\]', 'gender'], ['^eeo\\[race\\]', 'ethnicity'], ['^eeo\\[veteran\\]', 'veteran'], ['^eeo\\[disability', 'disability'], ['^eeo\\[age', 'dob'], ['^consent\\[', 'agreement'], ['^pronouns', 'pronouns']],
      container: '.application-question, .application-additional', labelIn: '.application-label .text, .application-label, h4' },
    { id: 'ashby', name: 'Ashby', host: /(^|\.)ashbyhq\.com$/, marker: '[class*="ashby-application-form"], #_systemfield_name',
      attrs: [['^_systemfield_name$', 'fullName'], ['^_systemfield_email$', 'email'], ['^_systemfield_phone', 'phone'], ['^_systemfield_resume$', 'resume'], ['^_systemfield_location$', 'location'], ['^_systemfield_eeoc_gender', 'gender'], ['^_systemfield_eeoc_race', 'ethnicity'], ['^_systemfield_eeoc_veteran', 'veteran'], ['^_systemfield_eeoc_disability', 'disability']],
      container: '.ashby-application-form-field-entry, [class*="fieldEntry"]', labelIn: '.ashby-application-form-question-title, label' },
    { id: 'workday', name: 'Workday', host: /(^|\.)(myworkdayjobs|myworkdaysite|workday)\.com$/, marker: '[data-automation-id^="formField-"], [data-automation-id="applyFlowPage"]',
      attrs: [['legalName.*firstName|legalNameSection_firstName', 'firstName'], ['legalName.*middleName|legalNameSection_middleName', 'middleName'], ['legalName.*lastName|legalNameSection_lastName', 'lastName'], ['preferredName.*firstName', 'preferredName'], ['addressLine1|addressSection_addressLine1', 'addressLine1'], ['addressLine2|addressSection_addressLine2', 'addressLine2'], ['addressSection_city|(^|--)city$', 'city'], ['countryRegion', 'state'], ['postalCode', 'postalCode'], ['(^|--)country$|countryDropdown|addressSection_country$', 'country'], ['countryPhoneCode|phone-code', 'phoneCountryCode'], ['phone-number|phoneNumber', 'phone'], ['phone-device-type|phoneType|deviceType', 'other'], ['phone-extension|extension', 'other'], ['^email$|emailAddress|(^|--)email$', 'email'], ['(^|--|-)source', 'howHeard'], ['previousWorker', 'other'], ['jobTitle', 'currentTitle'], ['(^|--)company(Name)?$', 'currentCompany'], ['(^|--)school(Name)?$', 'school'], ['(^|--)degree$', 'degree'], ['fieldOfStudy', 'fieldOfStudy'], ['gradeAverage', 'grade'], ['linkedin', 'linkedin'], ['(^|--)url$|websiteURL', 'portfolio'], ['gender', 'gender'], ['ethnicity|race', 'ethnicity'], ['veteran', 'veteran'], ['disability', 'disability'], ['dateOfBirth', 'dob'], ['agreementCheckbox|termsAndConditions|acceptTerms', 'agreement']],
      container: '[data-automation-id^="formField-"]', labelIn: 'label, legend' },
    { id: 'smartrecruiters', name: 'SmartRecruiters', host: /(^|\.)smartrecruiters\.com$/, marker: 'oc-apply-form, spl-form, [data-test="application-form"]',
      attrs: [['^first-?name$', 'firstName'], ['^last-?name$', 'lastName'], ['^(confirm-?)?email$', 'email'], ['^phone-?number$|^phone$', 'phone'], ['^linked-?in', 'linkedin'], ['^web-?site$|^portfolio', 'portfolio'], ['^(current-?)?location$|^city$', 'location'], ['hiring-?manager-?message|message-to-hiring', 'whyCompany']],
      container: 'spl-form-field, .form-field, [class*="field"]', labelIn: 'label, legend' },
    { id: 'icims', name: 'iCIMS', host: /(^|\.)icims\.com$/, marker: '#iCIMS_MainWrapper, [id*="PersonProfileFields"], .iCIMS_InfoMsg',
      attrs: [['PersonProfileFields\\.FirstName|(^|_)FirstName$', 'firstName'], ['PersonProfileFields\\.MiddleName', 'middleName'], ['PersonProfileFields\\.LastName|(^|_)LastName$', 'lastName'], ['PersonProfileFields\\.Email|(^|_)Email$', 'email'], ['PhoneNumber|PersonProfileFields\\.Phone', 'phone'], ['AddressStreet1|Address1', 'addressLine1'], ['AddressStreet2|Address2', 'addressLine2'], ['AddressCity', 'city'], ['AddressState', 'state'], ['AddressZip', 'postalCode'], ['AddressCountry', 'country']],
      container: '.iCIMS_TableRow, .form-group, .iCIMS_Field', labelIn: 'label, .iCIMS_FieldLabel' },
    { id: 'taleo', name: 'Taleo', host: /(^|\.)taleo\.net$/, marker: '[id*="cpi-cfrmsub"], .editablesection, #requisitionDescriptionInterface',
      attrs: [['_FirstName$', 'firstName'], ['_MiddleName$', 'middleName'], ['_LastName$', 'lastName'], ['_EmailAddress$', 'email'], ['_(Mobile|Home|Work)Phone$', 'phone'], ['_Address$|_Address1$', 'addressLine1'], ['_Address2$', 'addressLine2'], ['_City$', 'city'], ['_ZipCode$|_PostalCode$', 'postalCode'], ['_ResidenceLocation|_Country$', 'country']],
      container: '.editablesection tr, .contentlinepanel, .inputcontainer', labelIn: 'label, .fieldlabel' },
    { id: 'successfactors', name: 'SuccessFactors', host: /(^|\.)(successfactors|sapsf)\.(com|eu|cn)$/, marker: '[id^="fbclc_"], .sapMInputBaseInner, #fbclc_userName',
      attrs: [['^fbclc_fName$', 'firstName'], ['^fbclc_lName$', 'lastName'], ['^fbclc_email$', 'email'], ['^fbclc_(cellPhone|phone|contactPhone)', 'phone'], ['^fbclc_(addressLine1|address)$', 'addressLine1'], ['^fbclc_addressLine2$', 'addressLine2'], ['^fbclc_city$', 'city'], ['^fbclc_(state|region)$', 'state'], ['^fbclc_(zip|zipCode|postalCode)$', 'postalCode'], ['^fbclc_country$', 'country'], ['^fbclc_pwd|password', 'password']],
      container: '.sapMFlexItem, .fieldContainer, tr', labelIn: 'label, .sapMLabel' },
  ];
  let system = null;
  try { system = SYSTEMS.find(s => s.host.test(host)) || SYSTEMS.find(s => document.querySelector(s.marker)) || null; } catch { system = null; }
  const sysAttrs = (system?.attrs || []).map(([p, k]) => [new RegExp(p, 'i'), k]);

  // ------------------------------------------------------------------ the page's controls, including open shadow roots
  const roots = [document];
  try { const walk = (root, depth) => { if (depth > 6 || roots.length > 200) return; for (const el of root.querySelectorAll('*')) if (el.shadowRoot) { roots.push(el.shadowRoot); walk(el.shadowRoot, depth + 1); } }; walk(document, 0); } catch { /* a page that resists walking: the document alone */ }
  const qa = sel => roots.flatMap(r => [...r.querySelectorAll(sel)]);
  const byId = (el, id) => { const r = el.getRootNode?.(); return (r && r.getElementById ? r.getElementById(id) : null) || document.getElementById(id); };
  const textOf = n => clean(n?.innerText ?? n?.textContent ?? '');
  const shown = el => {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false;
    try { if (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true, checkVisibilityCSS: true })) return false; } catch { }
    return true;
  };
  // never look inside these: CAPTCHA widgets, cookie banners, site search
  const OFF_LIMITS = '.g-recaptcha, .grecaptcha-badge, .h-captcha, .cf-turnstile, [data-sitekey], #px-captcha, [id*="captcha" i], [class*="captcha" i], #onetrust-consent-sdk, #onetrust-banner-sdk, #CybotCookiebotDialog, [id*="cookie" i], [class*="cookie-banner" i], [class*="cookie-consent" i], [aria-label*="cookie" i], [role="search"], form[action*="search" i]';
  const offLimits = el => { try { return !!el.closest(OFF_LIMITS); } catch { return false; } };

  // ------------------------------------------------------------------ labels
  const GENERIC = /^(attach|upload|browse|choose( a)? file|select|select one|select an option|please select|choose|type here|enter|enter manually|start typing|search|optional|required|\.\.\.|-+)$/i;
  const stripReq = s => clean(String(s || '').replace(/[*✱∗]/g, ' ').replace(/\((required|optional)\)/ig, ' ').replace(/\brequired\b\s*$/i, ''));
  const labelEls = el => { try { return el.labels ? [...el.labels] : []; } catch { return []; } };
  const labelOwnText = l => {
    // a label wrapping its control: prefer its label-looking part, else its text without the control's own
    const inner = l.querySelector('.application-label .text, .application-label, [class*="label" i]:not(input):not(select):not(textarea), [class*="question" i], [class*="title" i]');
    if (inner && !inner.querySelector('input, select, textarea') && textOf(inner)) return textOf(inner);
    const c = l.cloneNode(true); c.querySelectorAll('input, select, textarea, option, button, ul, [role="listbox"], [class*="dropdown" i], [class*="error" i]').forEach(x => x.remove());
    return clean(c.textContent);
  };
  const ariaBy = (el, attr) => clean((el.getAttribute?.(attr) || '').split(/\s+/).filter(Boolean).map(id => byId(el, id)).filter(Boolean).map(textOf).join(' '));
  // the closest short text before the control: a container's label element, or a preceding sibling
  const nearText = el => {
    let node = el;
    for (let depth = 0; depth < 5 && node && node.parentElement && !/^(FORM|BODY)$/.test(node.parentElement.tagName); depth++) {
      let sib = node.previousElementSibling, tries = 0;
      while (sib && tries++ < 3) {
        if (!sib.matches('script, style, input, select, textarea, button') && !sib.querySelector('input, select, textarea')) { const t = textOf(sib); if (t && t.length <= 300) return t; }
        sib = sib.previousElementSibling;
      }
      node = node.parentElement;
    }
    return '';
  };
  const containerLabel = el => {
    if (!system) return '';
    try { const c = el.closest(system.container); if (!c) return ''; const l = [...c.querySelectorAll(system.labelIn)].find(x => !x.contains(el) || x.tagName === 'LABEL'); return l ? (l.tagName === 'LABEL' ? labelOwnText(l) : textOf(l)) : ''; } catch { return ''; }
  };
  const attrText = el => [el.getAttribute?.('name'), el.id, el.getAttribute?.('data-automation-id'), el.closest?.('[data-automation-id^="formField-"]')?.getAttribute('data-automation-id'), el.getAttribute?.('data-qa'), el.getAttribute?.('data-testid')].filter(Boolean);

  // ------------------------------------------------------------------ collect the fields
  const isTextual = el => el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(checkbox|radio|file|submit|button|image|reset|hidden|range|color)$/i.test(el.type));
  function collect() {
    const out = []; const seen = new Set();
    const controls = qa('input, select, textarea, [contenteditable=""], [contenteditable="true"], [role="combobox"], [role="textbox"], button[aria-haspopup="listbox"]');
    const byName = new Map(), byNode = new Map();
    for (const el of controls) {
      if (seen.has(el)) continue; seen.add(el);
      const tag = el.tagName; const type = (el.getAttribute('type') || '').toLowerCase();
      if (tag === 'INPUT' && /^(hidden|submit|button|image|reset|search)$/.test(type)) continue;
      if (el.getAttribute('aria-hidden') === 'true' || el.disabled) continue;
      if (offLimits(el)) continue;
      if (el.matches('[contenteditable] [contenteditable], [role="combobox"] input, [role="combobox"] [role="textbox"]') && !el.matches('input[role="combobox"]')) continue;
      if (tag === 'INPUT' && (type === 'radio' || type === 'checkbox')) {
        const lab = labelEls(el)[0];
        if (!shown(el) && !shown(lab) && !shown(el.parentElement)) continue;
        // radios and tick boxes that belong together: the same name in the same form, else the same fieldset or group
        const t2 = type === 'radio' ? 'radio' : 'checkbox';
        let f = null;
        if (el.name) { const k = `${t2}|${el.name}|${el.form?.id || el.form?.getAttribute('name') || ''}`; f = byName.get(k); if (!f) { f = { el, els: [], type: t2 }; byName.set(k, f); out.push(f); } }
        else {
          const grp = el.closest('fieldset, [role="radiogroup"], [role="group"]');
          if (grp) { const m = byNode.get(grp) || new Map(); byNode.set(grp, m); f = m.get(t2); if (!f) { f = { el, els: [], type: t2 }; m.set(t2, f); out.push(f); } }
          else { f = { el, els: [], type: t2 }; out.push(f); }
        }
        f.els.push(el);
        continue;
      }
      if (tag === 'INPUT' && type === 'file') { if (!shown(el) && !shown(el.closest('[role="group"], label, div'))) continue; out.push({ el, els: [el], type: 'file' }); continue; }
      if (!shown(el)) continue;
      let t = tag === 'SELECT' ? 'select' : tag === 'TEXTAREA' ? 'textarea' : (el.getAttribute('role') === 'combobox' || el.matches('button[aria-haspopup="listbox"]')) ? 'combo' : el.isContentEditable && tag !== 'INPUT' ? 'editable' : el.getAttribute('role') === 'textbox' && tag !== 'INPUT' ? 'editable' : (type || 'text');
      if (tag === 'INPUT' && el.getAttribute('list')) t = 'text';
      // a search box that only offers choices after Enter (Workday's multi-select prompts): Lookout never presses Enter
      if (tag === 'INPUT' && (el.matches('[data-automation-id="searchBox"]') || el.closest('[data-automation-id*="multiselect" i], [data-automation-id*="multiSelect"]'))) t = 'search';
      out.push({ el, els: [el], type: t });
    }
    // yes/no answered with two buttons (Ashby and others): a pair of short "Yes" / "No" buttons under one parent
    const parents = new Set();
    for (const b of qa('button')) {
      const t = norm(b.innerText || b.textContent); if (t !== 'yes' && t !== 'no') continue;
      if (b.type === 'submit' || offLimits(b) || !shown(b)) continue; parents.add(b.parentElement);
    }
    for (const p of parents) {
      const bs = [...p.querySelectorAll(':scope > button')].filter(b => /^(yes|no)$/.test(norm(b.innerText || b.textContent)));
      if (bs.length === 2) out.push({ el: bs[0], els: bs, type: 'buttons' });
    }
    // fill in each field's label, options and required flag
    for (const f of out) describe(f);
    return out.filter(f => f.type !== 'checkbox' || f.els.length === 1 || f.label);
  }

  function describe(f) {
    const el = f.el; const texts = []; const add = (src, t) => { t = stripReq(t); if (t && !GENERIC.test(t) && t.length <= 400) texts.push({ src, t }); };
    const isGroup = f.type === 'radio' || (f.type === 'checkbox' && f.els.length > 1) || f.type === 'buttons';
    const grp = isGroup ? (el.closest('fieldset, [role="radiogroup"], [role="group"]') || null) : (f.type === 'file' ? el.closest('[role="group"]') : null);
    let raw = '';
    if (grp) { const lg = grp.matches('fieldset') ? grp.querySelector(':scope > legend') : null; const t = lg ? textOf(lg) : ariaBy(grp, 'aria-labelledby') || grp.getAttribute('aria-label') || ''; add('label', t); raw ||= t; }
    if (!isGroup) {
      const a = ariaBy(el, 'aria-labelledby'); add('label', a); raw ||= a;
      const l = labelEls(el).map(labelOwnText).join(' '); add('label', l); raw ||= GENERIC.test(stripReq(l)) ? '' : l;
      const al = el.getAttribute('aria-label') || ''; add('label', al); raw ||= al;
    }
    const cl = containerLabel(el); add('label', cl); raw ||= cl;
    const near = (isGroup ? nearText(grp || commonParent(f.els)) : nearText(el)); add('near', near); raw ||= near;
    const ph = el.getAttribute('placeholder') || el.getAttribute('data-placeholder') || ''; add('placeholder', ph); raw ||= GENERIC.test(stripReq(ph)) ? '' : ph;
    add('placeholder', el.getAttribute('title') || '');
    for (const a of attrText(el)) add('name', human(a));
    f.texts = texts;
    f.label = stripReq(raw) || (texts[0]?.t || '') || human(el.name || el.id || '');
    f.label = f.label.slice(0, 200);
    f.raw = raw;
    // options
    if (f.type === 'select') f.options = [...el.options].map((o, i) => ({ i, text: clean(o.textContent), value: o.value, el: o, ph: (o.value === '' && i === 0) || o.disabled }));
    else if (f.type === 'radio' || f.type === 'checkbox' || f.type === 'buttons') f.options = f.els.map((x, i) => ({ i, text: f.type === 'buttons' ? textOf(x) : (labelEls(x).map(labelOwnText).join(' ') || clean(x.closest('label')?.textContent) || clean(x.parentElement?.textContent) || x.value), value: x.value || '', el: x }));
    else f.options = [];
    if (f.type === 'checkbox' && f.els.length === 1) { // a single checkbox: its own label is its question
      const own = f.options[0]?.text || ''; if (own && own !== f.label) { f.texts.unshift({ src: 'label', t: stripReq(own) }); if (!raw) f.label = stripReq(own).slice(0, 200); }
    }
    const reqText = /[*✱∗]|\(required\)/i.test(raw) || !!el.closest('label, .field-wrapper, .application-question, [data-automation-id^="formField-"]')?.querySelector('.required, [class*="required" i], abbr[title="required"]');
    f.required = f.els.some(x => x.required || x.getAttribute('aria-required') === 'true') || grp?.getAttribute?.('aria-required') === 'true' || reqText;
    f.autocomplete = (el.getAttribute('autocomplete') || '').toLowerCase();
    classify(f);
  }
  function commonParent(els) { let p = els[0]?.parentElement; while (p && !els.every(e => p.contains(e))) p = p.parentElement; return p || els[0]; }

  // ------------------------------------------------------------------ what each field is
  const W = { label: 10, near: 7, placeholder: 6, name: 5 };
  function classify(f) {
    const set = (kind, score, how) => { f.kind = kind; f.score = score; f.how = how; f.cls = clsOf(kind); };
    if (f.type === 'password') return set('password', 100, 'type');
    const el = f.el;
    // 1. the autocomplete attribute, when the site gives one
    const tokens = f.autocomplete.split(/\s+/).filter(t => t && !/^(section-.*|shipping|billing|home|work|mobile|fax|pager|on|off|nope|false|new-field.*)$/.test(t));
    const ac = tokens[tokens.length - 1];
    if (ac) { const k = KINDS.find(k => (k.ac || []).includes(ac)); if (k) return fix(f, set(k.key, 100, 'autocomplete')); }
    // 2. a careers system's stable attribute names
    if (system) {
      const sp = system.special?.(el); if (sp) return fix(f, set(sp, 60, system.id));
      for (const a of attrText(el)) for (const [re, k] of sysAttrs) if (re.test(a)) return fix(f, set(k, 50, system.id));
    }
    // 3. labels, scored. A label put as a yes/no question ("Are you…", "Do you have…") is only one of the kinds
    // that are questions (work authorisation, sponsorship, relocation, notice, …), never a plain detail like a country.
    const question = /^(are|do|does|will|would|have|has|can|could|is|did|were|should)\b/i.test(stripReq(f.raw || f.label));
    let best = null, bestScore = 0;
    for (const k of KINDS) {
      if (question && k.cls === 'fill' && !k.q) continue;
      let s = 0; const used = new Set();
      for (const { src, t } of f.texts) {
        const n = norm(t); if (!n || used.has(src + n)) continue; used.add(src + n);
        if (k.notRe.some(r => r.test(n))) continue;
        if (k.re.some(r => r.test(n))) s += W[src]; else if (k.weakRe.some(r => r.test(n))) s += W[src] / 2;
      }
      if (k.optRe && f.options.length >= 2) { const real = f.options.filter(o => !isPlaceholder(o.text)); if (real.length && real.filter(o => k.optRe.test(norm(o.text))).length / real.length >= 0.6) s += 30; }
      s *= k.boost;
      if (s > bestScore) { bestScore = s; best = k; }
    }
    // the field's type speaks too
    if (f.type === 'email' && (!best || bestScore < 10)) { best = KIND.email; bestScore = 10; }
    if (f.type === 'tel' && (!best || bestScore < 10) && KIND.phone) { best = KIND.phone; bestScore = 10; }
    if (!best || bestScore < 5) return fix(f, set(f.type === 'file' ? 'file' : 'other', 0, 'none'));
    return fix(f, set(best.key, Math.round(bestScore), 'label'));
  }
  // what a kind can mean for this kind of control
  function fix(f) {
    const k = f.kind;
    if (f.type === 'file') { if (k !== 'resume' && k !== 'coverLetter') { f.kind = 'file'; f.cls = 'file'; } else f.cls = 'file'; return; }
    if (k === 'resume') { f.kind = 'whyCompany'; f.cls = 'needs'; f.note = 'resume-text'; return; } // "paste your résumé" boxes
    if (f.type === 'checkbox' && f.els.length === 1 && f.cls === 'fill' && !/^(relocate|sponsorship|workAuth)$/.test(k)) { f.kind = 'other'; f.cls = 'other'; }
    // two questions in one label ("What city are you in? Will you come to the office?") are for you to answer
    if (f.cls === 'fill' && (String(f.raw).match(/\?/g) || []).length >= 2) { f.kind = 'whyCompany'; f.cls = 'needs'; }
    // a long free-text box that is not plainly one of the short answers is a question in your own words
    if (f.cls === 'other' && (f.type === 'textarea' || f.type === 'editable') && f.label.length > 25) { f.kind = 'whyCompany'; f.cls = 'needs'; }
  }

  // ------------------------------------------------------------------ the value a field holds now
  const isPlaceholder = t => { const n = norm(t); return !n || /^(select|choose|please (select|choose)|pick|none selected|select one|select an option|select\b.*|choose\b.*|\-+)$/.test(n); };
  function comboValue(f) {
    const el = f.el;
    if (el.tagName === 'INPUT' && el.value) return el.value;
    let box = el; for (let i = 0; i < 4 && box.parentElement && box.getBoundingClientRect().width < 60; i++) box = box.parentElement;
    const ctl = el.closest('[class*="control" i], [class*="select__value" i], [class*="value-container" i]') || (el.tagName === 'BUTTON' ? el : box);
    const c = ctl.cloneNode(true); c.querySelectorAll('input, [class*="placeholder" i], [class*="indicator" i], [aria-live], svg, style').forEach(x => x.remove());
    const t = clean(c.textContent); return isPlaceholder(t) || GENERIC.test(t) ? '' : t;
  }
  function current(f) {
    const el = f.el;
    switch (f.type) {
      case 'select': { const o = el.options[el.selectedIndex]; return !o || (o.value === '' && el.selectedIndex === 0) || isPlaceholder(o.textContent) ? '' : clean(o.textContent); }
      case 'radio': return f.options.filter(o => o.el.checked).map(o => o.text).join(', ');
      case 'checkbox': return f.els.length === 1 ? (el.checked ? 'Ticked' : '') : f.options.filter(o => o.el.checked).map(o => o.text).join(', ');
      case 'buttons': return f.options.filter(o => o.el.getAttribute('aria-pressed') === 'true' || o.el.getAttribute('aria-checked') === 'true' || /\b(active|selected|checked|isSelected)\b/i.test(o.el.className)).map(o => o.text).join(', ');
      case 'combo': return comboValue(f);
      case 'file': return [...(el.files || [])].map(x => x.name).join(', ');
      case 'editable': return clean(el.innerText);
      default: return String(el.value ?? '');
    }
  }

  // ------------------------------------------------------------------ sign-in, codes and bot checks
  const CHALLENGE_HOSTS = [/(^|\.)recaptcha\.net$/, /(^|\.)hcaptcha\.com$/, /^challenges\.cloudflare\.com$/, /(^|\.)arkoselabs\.com$/, /(^|\.)funcaptcha\.com$/, /(^|\.)geetest\.com$/, /(^|\.)captcha-delivery\.com$/, /(^|\.)perimeterx\.net$/, /(^|\.)px-cloud\.net$/, /(^|\.)awswaf\.com$/, /captcha/i];
  const isChallengeSrc = src => { try { const u = new URL(src, location.href); if (/(^|\.)google\.com$/.test(u.hostname) && /\/recaptcha\//.test(u.pathname)) return true; return CHALLENGE_HOSTS.some(r => r.test(u.hostname)); } catch { return false; } };
  const CHALLENGE_WIDGETS = '.g-recaptcha, .h-captcha, .cf-turnstile, #px-captcha, #challenge-form, #challenge-stage, #cf-challenge-running, .cf-browser-verification, #captcha-container, [data-sitekey], iframe[title*="challenge" i], iframe[title*="captcha" i]';
  const CHALLENGE_TEXT = /verify (that )?you are (a )?human|are you a robot|i m not a robot|checking (if the site connection is secure|your browser)|press (and|&) hold|complete the security check|unusual traffic|confirm you are (a )?human|human verification/;
  function gates(fields) {
    const found = [];
    const bigEnough = el => { const r = el.getBoundingClientRect(); return r.width >= 60 && r.height >= 30 && shown(el); };
    const pw = qa('input[type="password"]').filter(shown);
    if (pw.length) found.push({ kind: 'signin', why: 'a password box' });
    const code = fields.filter(f => f.kind === 'otp' && shown(f.el));
    if (code.length) found.push({ kind: 'code', why: 'a code box' });
    const frames = qa('iframe').filter(f => isChallengeSrc(f.getAttribute('src') || '') && !/size=invisible/.test(f.getAttribute('src') || '') && !f.closest('.grecaptcha-badge'));
    const widgets = qa(CHALLENGE_WIDGETS).filter(w => !w.closest('.grecaptcha-badge') && w.getAttribute('data-size') !== 'invisible');
    const visible = [...frames.filter(bigEnough), ...widgets.filter(bigEnough)];
    const words = norm((document.title || '') + ' ' + (document.body?.innerText || '').slice(0, 4000));
    const interstitial = CHALLENGE_TEXT.test(words) || /^just a moment/.test(norm(document.title)) || !!qa('#challenge-form, #challenge-stage, #cf-challenge-running, .cf-browser-verification, #px-captcha').length;
    const fillable = fields.filter(f => f.cls === 'fill' || f.cls === 'other').length;
    if (interstitial || (visible.length && fillable < 3)) found.push({ kind: 'check', why: interstitial ? 'a "verify you are human" page' : 'a check widget' });
    return { gates: found, inFormCheck: !interstitial && visible.length > 0 && fillable >= 3 };
  }
  // frames this copy of the reader cannot see into (another site's form embedded in the page)
  function otherFrames() {
    return qa('iframe, frame').filter(f => { const r = f.getBoundingClientRect(); return r.width >= 150 && r.height >= 100 && shown(f) && !isChallengeSrc(f.getAttribute('src') || ''); })
      .map(f => { let reachable = false; try { reachable = !!f.contentDocument; } catch { } let src = ''; try { src = new URL(f.getAttribute('src') || 'about:blank', location.href).href; } catch { } return { src, host: (() => { try { return new URL(src).hostname; } catch { return ''; } })(), reachable }; })
      .filter(x => !x.reachable && /^https?:/.test(x.src));
  }

  // ------------------------------------------------------------------ choosing an option
  const YES = ['yes', 'y', 'true', 'yes i am', 'yes i do', 'yes i will', 'i am', 'i do', 'i will', 'i can'];
  const NO = ['no', 'n', 'false', 'no i am not', 'no i do not', 'no i will not', 'i am not', 'i do not', 'i will not', 'i don t', 'i can not', 'i cannot'];
  const DEGREES = [
    ['phd', 'ph d', 'doctorate', 'doctoral', 'doctor of philosophy', 'd phil', 'dphil'],
    ['master', 'masters', 'master s', 'master s degree', 'masters degree', 'ms', 'm s', 'msc', 'm sc', 'ma', 'm a', 'm tech', 'mtech', 'me', 'm e', 'meng', 'm eng', 'mba', 'postgraduate', 'post graduate', 'master of'],
    ['bachelor', 'bachelors', 'bachelor s', 'bachelor s degree', 'bachelors degree', 'bs', 'b s', 'bsc', 'b sc', 'ba', 'b a', 'b tech', 'btech', 'be', 'b e', 'beng', 'b eng', 'bca', 'b com', 'bcom', 'undergraduate', 'bachelor of'],
    ['associate', 'associates', 'associate s', 'associate degree'],
    ['high school', 'secondary', 'ged', 'higher secondary', '12th'],
    ['diploma'],
  ];
  const ALIAS = { US: ['united states', 'united states of america', 'usa', 'u s a', 'u s', 'america'], GB: ['united kingdom', 'uk', 'u k', 'great britain', 'britain', 'england'], AE: ['uae', 'united arab emirates'], KR: ['south korea', 'korea republic of', 'republic of korea', 'korea'], RU: ['russia', 'russian federation'], VN: ['vietnam', 'viet nam'], CZ: ['czechia', 'czech republic'], NL: ['netherlands', 'the netherlands', 'holland'], TR: ['turkey', 'turkiye'], IN: ['india', 'bharat'], IR: ['iran', 'iran islamic republic of'], TW: ['taiwan'], HK: ['hong kong', 'hong kong sar'], CN: ['china', 'people s republic of china'], DE: ['germany', 'deutschland'], CI: ['cote d ivoire', 'ivory coast'], MM: ['myanmar', 'burma'], SY: ['syria'], LA: ['laos'], BO: ['bolivia'], VE: ['venezuela'], TZ: ['tanzania'], MD: ['moldova'], PS: ['palestine'] };
  const ISO3 = { US: 'usa', GB: 'gbr', IN: 'ind', DE: 'deu', FR: 'fra', CA: 'can', AU: 'aus', NL: 'nld', IE: 'irl', SG: 'sgp', AE: 'are', ES: 'esp', IT: 'ita', BR: 'bra', MX: 'mex', JP: 'jpn', CN: 'chn', PL: 'pol', SE: 'swe', CH: 'che' };
  let regions = null;
  const regionNames = () => {
    if (regions) return regions; regions = {};
    try { const dn = new Intl.DisplayNames(['en'], { type: 'region' }); for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) { const c = String.fromCharCode(a, b); const n = dn.of(c); if (n && n !== c && !/unknown/i.test(n)) regions[c] = n; } } catch { }
    return regions;
  };
  const countryCands = value => {
    const v = norm(value); const R = regionNames(); let code = /^[a-z]{2}$/.test(v) ? v.toUpperCase() : '';
    if (!code) code = Object.keys(R).find(c => norm(R[c]) === v) || Object.keys(ALIAS).find(c => ALIAS[c].includes(v)) || Object.keys(ISO3).find(c => ISO3[c] === v) || '';
    if (!code) return [v];
    return [...new Set([norm(R[code] || ''), ...(ALIAS[code] || []), code.toLowerCase(), ISO3[code] || ''].filter(Boolean))];
  };
  const candidates = (value, kind) => {
    const v = norm(value);
    if (/^(workAuth|sponsorship|relocate)$/.test(kind) || /^(yes|no)$/.test(v)) return v.startsWith('y') ? YES : v.startsWith('n') ? NO : [v];
    if (kind === 'country' || kind === 'phoneCountryCode' && /[a-z]/.test(v)) return countryCands(value);
    if (kind === 'phoneCountryCode') return []; // a dial code is matched by its digits alone (see ccDigits), never by an option's value "1"
    if (kind === 'degree') { const g = DEGREES.find(g => g.some(d => v === d || v.startsWith(d + ' '))); return g ? [v, ...g] : [v]; }
    return [v];
  };
  const range = t => { // "1-3 years", "5+", "less than 1", "10 or more", "3"
    const n = norm(t); let m;
    if ((m = n.match(/(\d+(?:\.\d+)?)\s*(?:to|-)\s*(\d+(?:\.\d+)?)/)) || (m = String(t).match(/(\d+(?:\.\d+)?)\s*[–—-]\s*(\d+(?:\.\d+)?)/))) return [Number(m[1]), Number(m[2])];
    if ((m = String(t).match(/(\d+(?:\.\d+)?)\s*\+/)) || (m = n.match(/(\d+(?:\.\d+)?)\s*(or more|and above|plus|or above)/)) || (m = n.match(/(more than|over|above|at least)\s*(\d+(?:\.\d+)?)/))) return [Number(m[2] ?? m[1]) + (/more than|over|above/.test(n) ? 0.001 : 0), Infinity];
    if ((m = n.match(/(less than|under|below|fewer than)\s*(\d+(?:\.\d+)?)/))) return [0, Number(m[2]) - 0.001];
    if ((m = n.match(/^(\d+(?:\.\d+)?)( years?| yrs?)?$/))) return [Number(m[1]), Number(m[1])];
    return null;
  };
  /** The index of the option that means `value`, or -1 when none does, or when two do equally (no guessing). */
  function pickOption(opts, value, kind) {
    if (value == null || value === '') return -1;
    const real = opts.filter(o => !o.ph && !isPlaceholder(o.text));
    const scored = [];
    const numeric = /^(yearsExp|gradYear)$/.test(kind) && /^\d+(\.\d+)?$/.test(String(value).trim());
    const cands = candidates(value, kind);
    const ccDigits = kind === 'phoneCountryCode' ? String(value).replace(/\D/g, '') : '';
    for (const o of real) {
      const t = norm(o.text), v = norm(o.value); let s = 0;
      if (numeric) { const n = Number(value); const r = range(o.text); if (r) { if (r[0] === n && r[1] === n) s = 100; else if (r[0] <= n && n < r[1]) s = 95; else if (r[0] <= n && n <= r[1]) s = 85; } }
      if (ccDigits) { const m = String(o.text).match(/\+\s?(\d{1,4})\b/) || String(o.value).match(/^\+?(\d{1,4})$/); if (m && m[1] === ccDigits) s = Math.max(s, 90); }
      for (const c of cands) {
        if (!c) continue;
        if (t === c || (v && v === c)) s = Math.max(s, 100);
        else if (t.startsWith(c + ' ') && c.length >= 2) s = Math.max(s, 80);
        else if (c.length >= 3 && c.startsWith(t + ' ') && t.length >= 3) s = Math.max(s, 60);
        else if (c.length >= 4 && (' ' + t + ' ').includes(' ' + c + ' ')) s = Math.max(s, 50);
      }
      // a location or a free value: every word of it in the option ("Bengaluru, India" in "Bengaluru, Karnataka, India")
      if (!s && /^(location|city|school|fieldOfStudy|currentCompany|howHeard|other)$/.test(kind || 'other')) { const words = norm(value).split(' ').filter(w => w.length > 1); if (words.length && words.every(w => (' ' + t + ' ').includes(' ' + w + ' '))) s = 55 - Math.min(10, t.length / 20); }
      if (s) scored.push({ i: o.i, s, len: t.length });
    }
    if (!scored.length) return -1;
    scored.sort((a, b) => b.s - a.s || a.len - b.len);
    if (scored.length > 1 && scored[1].s === scored[0].s && !(scored[0].s >= 50 && scored[0].len < scored[1].len && kind === 'location')) {
      // the same dial code for two countries (+1): the one naming your country wins
      if (ccDigits && arg.values?.country) { const cc = countryCands(arg.values.country); const hit = scored.filter(x => x.s === scored[0].s && cc.some(c => (' ' + norm(opts[x.i].text) + ' ').includes(' ' + c + ' '))); if (hit.length === 1) return hit[0].i; }
      return -1;
    }
    return scored[0].s >= 50 ? scored[0].i : -1;
  }

  // ------------------------------------------------------------------ setting values the way frameworks notice
  const protoOf = el => { const w = el.ownerDocument.defaultView || window; return el.tagName === 'TEXTAREA' ? w.HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? w.HTMLSelectElement.prototype : w.HTMLInputElement.prototype; };
  const setNative = (el, prop, v) => { const d = Object.getOwnPropertyDescriptor(protoOf(el), prop); if (d?.set) d.set.call(el, v); else el[prop] = v; };
  const fire = (el, type, init = {}) => el.dispatchEvent(type === 'input' ? new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: init.data ?? null }) : new Event(type, { bubbles: true, composed: true }));
  const FORBID = /\b(submit|apply|send|next|continue|proceed|review|finish|complete|sign ?in|log ?in|sign ?up|register|create (an )?account|agree|accept|confirm|save|upload|verify|start|begin|delete|remove|withdraw)\b/i;
  /** Lookout only clicks controls it chose to answer a question: never a button that moves, sends or agrees. */
  const mayClick = (el, why) => {
    if (!el || offLimits(el)) return false;
    if (el.closest('form') && (el.type === 'submit' || el.getAttribute('type') === 'submit')) return false;
    if (el.tagName === 'A' && /^https?:|^\//.test(el.getAttribute('href') || '')) return false;
    if (why === 'option' || why === 'radio' || why === 'checkbox') return true;
    const t = clean(el.innerText || el.value || el.getAttribute('aria-label') || '');
    if (why === 'yesno') return /^(yes|no)$/i.test(t);
    return !FORBID.test(t);
  };
  const press = (el, why) => {
    if (!mayClick(el, why)) return false;
    const r = el.getBoundingClientRect(); const o = { bubbles: true, cancelable: true, composed: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, button: 0, view: el.ownerDocument.defaultView };
    try { el.dispatchEvent(new PointerEvent('pointerdown', o)); } catch { }
    el.dispatchEvent(new MouseEvent('mousedown', o));
    try { el.dispatchEvent(new PointerEvent('pointerup', o)); } catch { }
    el.dispatchEvent(new MouseEvent('mouseup', o)); el.dispatchEvent(new MouseEvent('click', o));
    return true;
  };
  const typeInto = (el, v) => {
    try { el.focus({ preventScroll: true }); } catch { }
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') { setNative(el, 'value', v); fire(el, 'input', { data: v }); fire(el, 'change'); }
    else { // contenteditable: the way typing does it, so the editor's own model changes too
      el.focus(); const sel = el.ownerDocument.getSelection(); const rg = el.ownerDocument.createRange(); rg.selectNodeContents(el); sel.removeAllRanges(); sel.addRange(rg);
      if (!el.ownerDocument.execCommand('insertText', false, v)) { el.textContent = v; fire(el, 'input', { data: v }); }
    }
    try { el.blur(); } catch { }
  };
  const boxFor = f => {
    if (f.type === 'radio' || f.type === 'buttons' || (f.type === 'checkbox' && f.els.length > 1)) return commonParent(f.els);
    if (f.type === 'checkbox') return labelEls(f.el)[0] || f.el;
    let b = f.el; for (let i = 0; i < 4 && b.parentElement && b.getBoundingClientRect().width < 60; i++) b = b.parentElement;
    if (f.type === 'combo' && f.el.tagName === 'INPUT') b = f.el.closest('[class*="control" i]') || b;
    return b;
  };
  const mark = f => {
    const b = boxFor(f); if (!b?.style) return;
    if (!S.prev.has(b)) S.prev.set(b, [b.style.outline, b.style.outlineOffset]);
    b.style.outline = '2px solid rgba(61, 170, 90, .85)'; b.style.outlineOffset = '1px';
    for (const e of f.els) S.boxOf.set(e, b); S.boxOf.set(b, b);
  };
  const unmark = b => { const p = S.prev.get(b); if (p && b.style) { b.style.outline = p[0]; b.style.outlineOffset = p[1]; S.prev.delete(b); } };
  if (!S.listening) {
    S.listening = true;
    // you changed a field Lookout filled: take the outline off, and from now on it is yours
    const yours = e => { if (!e.isTrusted) return; const t = e.composedPath?.()[0] || e.target; const b = S.boxOf.get(t) || (t.closest && S.boxOf.get(t.closest('label'))); if (b) { unmark(b); } S.filled.delete(t); };
    document.addEventListener('input', yours, true); document.addEventListener('change', yours, true);
  }

  async function fillCombo(f, value, kind) {
    const el = f.el; if (!mayClick(el, 'combo')) return false;
    const before = new Set(qa('[role="listbox"]').filter(shown));
    const findOptions = () => {
      const ids = [...new Set([el.getAttribute('aria-controls'), el.getAttribute('aria-owns'), el.parentElement?.closest('[role="combobox"]')?.getAttribute('aria-controls')].filter(Boolean).flatMap(s => s.split(/\s+/)))];
      let lists = [...new Set(ids.map(id => byId(el, id)))].filter(l => l && shown(l));
      if (!lists.length) lists = qa('[role="listbox"]').filter(l => shown(l) && !before.has(l)); // the list that opened
      if (!lists.length) { let p = el; for (let i = 0; i < 4 && p.parentElement; i++) p = p.parentElement; lists = qa('[role="listbox"]').filter(l => shown(l) && p.contains(l)); }
      let opts = lists.flatMap(l => [...l.querySelectorAll('[role="option"]')]);
      // react-select menus without ARIA roles: its option ids and class names
      if (!opts.length) opts = qa('[id^="react-select-"][id*="-option-"], [class*="__option" i]').filter(o => !o.querySelector('[class*="__option" i]'));
      return [...new Set(opts)].filter(o => shown(o) && o.getAttribute('aria-disabled') !== 'true').map((o, i) => ({ i, text: textOf(o), value: o.getAttribute('data-value') || '', el: o }));
    };
    const waitOptions = async ms => { const t0 = Date.now(); let o = []; while (Date.now() - t0 < ms) { o = findOptions(); if (o.length) { await sleep(120); return findOptions(); } await sleep(80); } return o; };
    const close = () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, composed: true })); try { el.blur(); } catch { } };
    el.scrollIntoView?.({ block: 'center' });
    try { el.focus({ preventScroll: true }); } catch { }
    press(el, 'combo');
    let opts = await waitOptions(700); let i = pickOption(opts, value, kind);
    if (i < 0 && el.tagName === 'INPUT') { // a searchable list: type what to look for, then choose from what it offers
      const q = kind === 'country' ? countryCands(value)[0] : kind === 'location' ? String(value).split(',')[0] : String(value);
      setNative(el, 'value', q); fire(el, 'input', { data: q });
      opts = await waitOptions(2500); i = pickOption(opts, value, kind);
    }
    if (i < 0) { if (el.tagName === 'INPUT' && el.value) { setNative(el, 'value', ''); fire(el, 'input'); } close(); return false; }
    const chosen = opts.find(o => o.i === i);
    if (!press(chosen.el, 'option')) { close(); return false; }
    await sleep(150);
    const now = comboValue(f); const ok = !!now && (norm(now).includes(norm(chosen.text).slice(0, 20)) || norm(chosen.text).includes(norm(now).slice(0, 20)));
    if (!ok) close();
    return ok ? chosen.text : false;
  }

  // a date the control can take: "2024" or "2024-05" in, the control's own format out ('' when it needs a day we do not know)
  const asDate = (v, f) => {
    const m = String(v).match(/^(\d{4})(?:-(\d{1,2}))?$/); if (!m) return String(v);
    const [, y, mo] = m; const ph = (f.el.getAttribute('placeholder') || '').toLowerCase();
    if (f.type === 'month') return mo ? `${y}-${mo.padStart(2, '0')}` : '';
    if (f.type === 'date') return '';
    if (/mm\s*[/.-]\s*yyyy/.test(ph)) return mo ? `${mo.padStart(2, '0')}/${y}` : '';
    if (/dd|mm/.test(ph)) return '';
    return y;
  };

  // the saved details, as the value for one kind of question on this page
  function valueFor(kind, f, fields) {
    const d = arg.values || {}; const s = k => String(d[k] ?? '').trim();
    switch (kind) {
      case 'fullName': return s('fullName') || [s('firstName'), s('lastName')].filter(Boolean).join(' ');
      case 'location': return s('location') || [s('city'), s('country')].filter(Boolean).join(', ');
      case 'phone': { const cc = s('phoneCountryCode'); const n = s('phone'); if (!n) return ''; const split = fields.some(x => x.kind === 'phoneCountryCode'); return split || !cc || n.startsWith('+') ? n : `${cc.startsWith('+') ? cc : '+' + cc} ${n}`; }
      case 'phoneCountryCode': { const cc = s('phoneCountryCode'); return f.type === 'select' || f.type === 'combo' ? (cc || s('country')) : cc; }
      case 'otherLink': return s('otherLink').split(/\n/)[0].trim();
      case 'gradYear': return asDate(s('gradYear'), f);
      case 'preferredName': return s('preferredName');
      default: return s(kind);
    }
  }

  async function fillOne(f, fields) {
    if (f.cls === 'never') return 'never';
    if (f.cls === 'left') return 'left';
    if (f.cls === 'agreement') return 'agreement';
    if (f.cls === 'file') return 'file';
    const assigned = arg.assign && Object.prototype.hasOwnProperty.call(arg.assign, f.key) ? String(arg.assign[f.key]) : null;
    if (f.cls === 'needs' && assigned === null) return 'needs';
    if (f.type === 'search') return current(f) ? 'yours' : 'needs';
    const now = current(f);
    const ours = S.filled.has(f.el) && S.filled.get(f.el) === now;
    if (now && !ours) return 'yours'; // never overwrite what you typed or chose
    const value = assigned !== null ? assigned : f.cls === 'fill' ? valueFor(f.kind, f, fields) : '';
    if (!value) return f.cls !== 'fill' ? 'unknown' : String(arg.values?.[f.kind] ?? '').trim() ? 'needs' : 'missing'; // saved, but not in a form this control takes
    if (f.el.readOnly && (f.type !== 'combo')) return 'needs';
    if (value === now) { S.ever.add(f.el); return 'filled'; }
    let done = false; const el = f.el;
    if (f.type === 'select') {
      const i = pickOption(f.options, value, f.kind);
      if (i >= 0) { try { el.focus({ preventScroll: true }); } catch { } setNative(el, 'selectedIndex', i); fire(el, 'input'); fire(el, 'change'); try { el.blur(); } catch { } done = el.selectedIndex === i; }
    } else if (f.type === 'radio' || (f.type === 'checkbox' && f.els.length > 1) || f.type === 'buttons') {
      const wanted = f.type === 'checkbox' ? String(value).split(/\s*,\s*/) : [value];
      let any = false;
      for (const w of wanted) {
        const i = pickOption(f.options, w, f.kind); if (i < 0) continue; const o = f.options[i].el;
        if (f.type === 'buttons') { if (press(o, 'yesno')) any = true; }
        else if (!o.checked) { if (mayClick(o, f.type)) { o.click(); if (!o.checked) { setNative(o, 'checked', true); fire(o, 'input'); fire(o, 'change'); } any = o.checked; } }
        else any = true;
      }
      done = any;
    } else if (f.type === 'checkbox') {
      // a single tick box ("I am willing to relocate"): ticked only for a plain yes, never when the label says "not"
      const lab = norm(f.label);
      if (/^y/i.test(value) && !/\b(not|no|don t|do not|never|unable|cannot|can t)\b/.test(lab) && mayClick(el, 'checkbox')) { el.click(); done = el.checked; }
      else return 'needs';
    } else if (f.type === 'combo') {
      const r = await fillCombo(f, value, f.kind); done = !!r; if (!done) return 'nochoice';
    } else if (f.type === 'file' || f.type === 'password') {
      return f.type;
    } else if (f.type === 'date' || f.type === 'month') {
      const v = f.kind === 'gradYear' ? value : asDate(value, f); if (!v) return 'needs'; typeInto(el, v); done = el.value === v;
    } else {
      if (f.el.maxLength > 0 && value.length > f.el.maxLength) return 'toolong';
      typeInto(el, value); done = f.type === 'editable' ? clean(el.innerText) === clean(value) : el.value === value;
    }
    if (!done) return f.type === 'select' || f.type === 'radio' || f.type === 'buttons' ? 'nochoice' : 'failed';
    S.filled.set(f.el, current(f)); S.ever.add(f.el); mark(f);
    return 'filled';
  }

  // ------------------------------------------------------------------ what goes back to the panel
  const sig = f => [f.type, f.el.name || '', f.el.id || '', norm(f.label).slice(0, 60)].join('|');
  const out = (f, status) => {
    const unrecorded = f.cls === 'never' || f.cls === 'left' || f.type === 'password';
    const v = unrecorded ? null : current(f);
    // empty: whether anything is in the field, without its value (so a required question left open is seen, even one
    // whose value is never read out, such as a personal question)
    let empty = true; try { empty = !String(current(f) ?? '').trim(); } catch { }
    return { key: f.key, sig: sig(f), label: f.label, kind: f.kind, cls: f.cls, how: f.how, score: f.score, type: f.type, required: !!f.required, status: status || '', empty,
      value: v === null ? null : String(v).slice(0, 4000), recorded: !unrecorded, filledByLookout: S.ever.has(f.el), changedByYou: S.ever.has(f.el) && !(S.filled.has(f.el) && S.filled.get(f.el) === current(f)),
      options: f.type === 'select' || f.type === 'radio' || f.type === 'buttons' || f.type === 'checkbox' ? f.options.filter(o => !isPlaceholder(o.text)).slice(0, 60).map(o => o.text.slice(0, 120)) : [] };
  };
  const summary = (fields, statuses) => {
    const g = gates(fields);
    const labelled = fields.filter(f => f.label && f.cls !== 'never');
    const app = fields.some(f => /^(firstName|lastName|fullName|email|phone|resume|coverLetter|linkedin)$/.test(f.kind));
    return { url: location.href, title: document.title.slice(0, 200), heading: clean(document.querySelector('h1, h2')?.textContent).slice(0, 200), top: window === window.top, system: system ? system.name : '',
      isForm: labelled.length >= 3 && app, gates: g.gates, inFormCheck: g.inFormCheck, frames: otherFrames(),
      fields: fields.map((f, i) => out(f, statuses ? statuses[i] : '')) };
  };

  if (cmd === 'focus') {
    let f = S.fields[Number(String(arg.key).split(':').pop())];
    if (!f || !f.el.isConnected || (arg.sig && sig(f) !== arg.sig)) { const fresh = collect(); fresh.forEach((x, i) => x.key = String(i)); f = fresh.find(x => sig(x) === arg.sig) || null; }
    if (!f) return { ok: false };
    const target = f.type === 'file' ? (f.el.closest('[role="group"], label, .field-wrapper, .application-question') || f.el) : f.el;
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    try { (f.type === 'file' ? (target.querySelector('button') || f.el) : f.el).focus({ preventScroll: true }); } catch { }
    return { ok: true };
  }

  const fields = collect();
  fields.forEach((f, i) => { f.key = String(i); });
  S.fields = fields;
  if (cmd === 'scan') return summary(fields);
  if (cmd === 'fill') {
    const g = gates(fields);
    if (g.gates.length) return { ...summary(fields), refused: true }; // a sign-in or check is in the way: nothing is touched
    const statuses = [];
    for (const f of fields) { try { statuses.push(await fillOne(f, fields)); } catch (e) { statuses.push('failed'); } }
    return summary(fields, statuses);
  }
  return { error: 'unknown command' };
}
