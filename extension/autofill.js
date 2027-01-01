// The form reader and filler. Injected into the page (and into each same-origin frame of it) only when you
// open the Lookout panel or click "Fill this form", so it must stay self-contained: no imports, no outside
// variables. Everything it knows about what forms ask comes in as `arg.vocab` (vocab.js).
//
//   formAgent('scan',  { vocab })                    what the page asks, any sign-in or check in the way
//   formAgent('fill',  { vocab, values, assign, role })  fill what it can (role.countries: where the job is, when known,
//                                                    for "may you work where this job is?"); `assign` ({ fieldKey: value }) overrides the
//                                                    rules for chosen fields (the seam for an AI agent later)
//   formAgent('focus', { key })                      scroll to a field and put the cursor in it
//   formAgent('read',  { vocab })                    the form for the person's agent: fields and buttons with ids (1.7.0)
//   formAgent('set',   { vocab, items })             the agent's answers by id ([{ id, value }]), under the same limits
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
    // The question may stand after a sentence or two ("This role travels. Are you able to…?"). One that starts with
    // how, why or when never asks for a plain detail either ("How many people worked at your current company?").
    const asked = stripReq(f.raw || f.label); const last = asked.split(/(?<=[.!?:])\s+/).filter(x => /\?\s*$/.test(x)).pop() || asked;
    const YESNO = /^(are|do|does|will|would|have|has|can|could|is|did|were|should|may|might|shall|am)\b/i;
    const question = YESNO.test(asked) || YESNO.test(last), other = /^(how|why|when)\b/i.test(asked);
    let best = null, bestScore = 0;
    for (const k of KINDS) {
      if (k.cls === 'fill' && !k.q && (question || (other && k.key !== 'gradYear'))) continue;
      // words in the label that rule a kind out do so for the whole field, whatever its name or placeholder says
      if (k.cls === 'fill' && f.texts.some(({ src, t }) => src === 'label' && k.notRe.some(r => r.test(norm(t))))) continue;
      let s = 0; const used = new Set();
      for (const { src, t } of f.texts) {
        const n = norm(t); if (!n || used.has(src + n)) continue; used.add(src + n);
        if (k.notRe.some(r => r.test(n))) continue;
        if (k.re.some(r => r.test(n))) s += W[src]; else if (n.split(' ').length <= 6 && k.weakRe.some(r => r.test(n))) s += W[src] / 2;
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
    const l = norm(f.raw || f.label);
    // ... also when they share one question mark ("What is your location, and are you open to travel?")
    if (f.cls === 'fill' && /\band (are|do|does|will|would|can|could|have|what|how|when|why|where) (you|your|is|are|does|do|the|will|would)\b/.test(l)) { f.kind = 'whyCompany'; f.cls = 'needs'; }
    // "If yes, please give their name": it hangs on another answer, which Lookout does not know. "If you do not live here,
    // would you relocate?" does not: your answer is the same either way.
    const hangs = /^(relocate|sponsorship)$/.test(k) ? /^if (yes|no|so|other|you are (\w+ ){0,2}(authori[sz]ed|eligible)|you (have )?(answered|selected|select|chose|choose|said))\b/ : /^if (?!(applicable|available|any|possible|needed|relevant|offered|hired|selected for|you have one)\b)/;
    if (f.cls === 'fill' && hangs.test(l)) { f.kind = 'whyCompany'; f.cls = 'needs'; }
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
  // A code box on the application form itself (Greenhouse asks for one after Submit and keeps its boxes on the page until
  // Submit is pressed again): once the person has typed the whole code, their part is done and the form goes on. A page
  // that asks for nothing but a code stays theirs until it is gone, and so does a code the form was already sent with
  // (S.codeSent: a refused one). The code is only compared here, on the page: it is never read out, kept or sent.
  function codeTyped(boxes, fields) {
    if (fields.filter(f => f.cls === 'fill' || f.cls === 'other').length < 3) return false;
    const vals = boxes.map(f => String(f.el.value || '').trim()); const all = vals.join('');
    if (S.codeSeen?.v !== all) S.codeSeen = { v: all, at: Date.now() };
    if (!all || all === S.codeSent) return false;
    if (boxes.length > 1) { if (!vals.every(Boolean)) return false; }
    else {
      const el = boxes[0].el; const WORDS = { four: 4, five: 5, six: 6, seven: 7, eight: 8 };
      const m = /\b(\d{1,2}|four|five|six|seven|eight)[- ](digit|character|letter|number)/i.exec(textOf(el.closest('fieldset, form') || el.parentElement).slice(0, 20000));
      const need = m ? Number(m[1]) || WORDS[m[1].toLowerCase()] : el.maxLength >= 4 && el.maxLength <= 8 ? el.maxLength : 0;
      if (need ? all.length < need : all.length < 4 || document.activeElement === el) return false;
    }
    return Date.now() - S.codeSeen.at >= 2000; // they have stopped typing
  }
  function gates(fields) {
    const found = [];
    const bigEnough = el => { const r = el.getBoundingClientRect(); return r.width >= 60 && r.height >= 30 && shown(el); };
    const pw = qa('input[type="password"]').filter(shown);
    if (pw.length) found.push({ kind: 'signin', why: 'a password box' });
    const code = fields.filter(f => f.kind === 'otp' && shown(f.el));
    if (code.length && !codeTyped(code, fields)) found.push({ kind: 'code', why: 'a code box' });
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
    if (MINE.test(kind) || /^(yes|no)$/.test(v)) return v.startsWith('y') ? YES : v.startsWith('n') ? NO : [v];
    if (kind === 'country' || kind === 'phoneCountryCode' && /[a-z]/.test(v)) return countryCands(value);
    if (kind === 'phoneCountryCode') return []; // a dial code is matched by its digits alone (see ccDigits), never by an option's value "1"
    if (kind === 'degree') { const g = DEGREES.find(g => g.some(d => v === d || v.startsWith(d + ' '))); return g ? [v, ...g] : [v]; }
    return [v];
  };
  // A yes or a no: the word alone, or a choice that starts with it. "I am…" or "I will…" with more behind it can be
  // anything ("I am an EU citizen", "I will require sponsorship"), so only the bare words count.
  const yesNoScore = (t, v, yes) => (yes ? YES : NO).includes(t) ? 100 : (yes ? /^(yes|y|true)\b/ : /^(no|n|false)\b/).test(t) ? 80 : (yes ? NO : YES).includes(t) || /^(yes|no|y|n|true|false)\b/.test(t) ? 0 : (yes ? YES : NO).includes(v) ? 100 : 0;
  // A choice that says more than yes or no says it for you: "Yes, I live in Canada", "Yes, with sponsorship". "Yes, without
  // restriction" is yours to say only when you may work there and need no sponsorship (`here`, see workFor).
  const FREE = /\b(without|unrestricted|any employer|(not|don t|no) (\w+ ){0,2}(need|require|sponsor|visa|restrict))/;
  const MINE = /^(workAuth|sponsorship|workFree|relocate)$/;
  const claimsMore = (t, kind, text = '') => {
    if (/\b(but|except|unless|citizen|resident|live|living|based|located|reside|already|holder|card|indefinitely|permanently)\b/.test(t)) return true;
    // "No, I am eligible to work in the U.S." says something about a country this question is not about
    if (here && kind !== 'relocate' && named(spelt(text)).list.some(c => !here.where.includes(c))) return true;
    if (kind !== 'workAuth' || !/^(yes|y|true)\b/.test(t)) return kind === 'sponsorship' && !!here?.may && /\bcurrently\b/.test(t);
    const rest = t.replace(/\b(without|(will |do )?not (\w+ )?(need|require)|don t (need|require)) .*$/, '');
    if (/\b(sponsor|permit|visa|permanent)/.test(rest)) return true;
    return FREE.test(t) && !(here && here.may && !here.needs);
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
    // several kinds of yes ("Yes, citizen", "Yes, work visa"): which one is a claim of its own, so it is yours to pick
    const starts = opts.filter(o => /^y/.test(norm(value)) ? /^(yes|y)\b/.test(norm(o.text)) : /^(no|n)\b/.test(norm(o.text))); const kindsOf = starts.length > 1 && !starts.some(o => /^(yes|y|no|n)$/.test(norm(o.text)));
    const cands = candidates(value, kind); const mine = MINE.test(kind);
    // not allowed there, and one choice says why ("I would need sponsorship"): that one says more than a bare No
    if (kind === 'workAuth' && here?.needs && !here.may) { const own = real.filter(o => { const t = norm(o.text); return /\b(need|require)\b.*\bspons/.test(t) && !/^y|\b(not|don t|without|no need)\b/.test(t); }); if (own.length === 1) return own[0].i; } const yesNo = /^(yes|no)$/.test(norm(value)) || (mine && /^[yn]/.test(norm(value)));
    const ccDigits = kind === 'phoneCountryCode' ? String(value).replace(/\D/g, '') : '';
    for (const o of real) {
      const t = norm(o.text), v = norm(o.value); let s = 0;
      if (yesNo) { if (mine && (claimsMore(t, kind, o.text) || (kindsOf && !(kind === 'workAuth' ? FREE.test(t) : kind === 'relocate' && /\b(willing|open|able) to relocate\b/.test(t))))) continue; s = yesNoScore(t, v, /^y/.test(norm(value))); if (s) scored.push({ i: o.i, s, len: t.length }); continue; }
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
    const yours = e => { if (!e.isTrusted) return; const t = e.composedPath?.()[0] || e.target; const b = S.boxOf.get(t) || (t.closest && S.boxOf.get(t.closest('label'))); if (b) { unmark(b); } S.filled.delete(t); (S.yours ||= new WeakSet()).add(t); };
    document.addEventListener('input', yours, true); document.addEventListener('change', yours, true);
  }

  async function fillCombo(f, value, kind, seen = null) {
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
    if (seen) seen.push(...opts.map(o => o.text).filter(Boolean));
    if (i < 0 && seen && opts.length) { // the agent's answer, said a little differently from the option ("Prefer not to say" for "I prefer not to say")
      const v = norm(value); const hit = opts.filter(o => { const t = norm(o.text); return v.length >= 3 && t.length >= 3 && (t.includes(v) || v.includes(t)); });
      if (hit.length === 1) i = hit[0].i;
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
  // Pay is written as you saved it, so a box that asks for it in another currency, or by the month or the hour, is left to
  // you, unless what you saved says the same.
  const MONEY = [['eur', /€|\beuros?\b|\beur\b/i], ['usd', /us\$|u\$s|\busd\b|us dollars?/i], ['gbp', /£|\bgbp\b|\bpounds?\b/i], ['inr', /₹|\binr\b|\brupees?\b|\blpa\b|\blakhs?\b/i], ['cad', /\bcad\b|\bca?\$/i], ['aud', /\baud\b|\ba\$/i],
    ['pln', /\bpln\b|zł|zloty/i], ['chf', /\bchf\b|swiss francs?/i], ['sek', /\bsek\b/i], ['nok', /\bnok\b/i], ['dkk', /\bdkk\b/i], ['cny', /\bcny\b|\brmb\b|\byuan\b/i], ['jpy', /¥|\bjpy\b|\byen\b/i], ['sgd', /\bsgd\b|\bs\$/i], ['brl', /\bbrl\b|\br\$|\breais\b/i], ['mxn', /\bmxn\b|mexican pesos?/i], ['cop', /\bcop\b|colombian pesos?/i], ['aed', /\baed\b|\bdirhams?\b/i],
    ['krw', /\bkrw\b|\bwon\b/i], ['ils', /₪|\b(ils|nis)\b|shekels?/i], ['huf', /\bhuf\b|forints?/i], ['czk', /\bczk\b|koruna/i], ['ron', /\bron\b/i], ['try', /₺/], ['zar', /\bzar\b/i], ['nzd', /\bnzd\b/i], ['hkd', /\bhkd\b/i], ['twd', /\b(twd|ntd)\b/i], ['php', /₱|\bphp\b|philippine pesos?/i], ['idr', /\bidr\b/i], ['thb', /\bthb\b/i], ['vnd', /\bvnd\b/i], ['myr', /\bmyr\b/i], ['sar', /\bsar\b|\briyals?\b/i]];
  const EVERY = [['hour', /\bhour|\/ ?hr?\b/i], ['day', /\bper day\b|\bdaily\b|\/ ?day\b/i], ['week', /\bweek/i], ['month', /\bmonth/i], ['year', /\byear|\bannual|\bp\.? ?a\b\.?|\blpa\b|\bper annum\b/i]];
  function payFor(saved, label) {
    const names = (list, t) => list.filter(([, re]) => re.test(t)).map(([k]) => k);
    const asks = names(MONEY, label), has = names(MONEY, saved); if (asks.length && has.length && !has.some(x => asks.includes(x))) return '';
    const per = names(EVERY, label), said = names(EVERY, saved); if (!per.length) return saved;
    return said.length ? (said.some(x => per.includes(x)) ? saved : '') : per.includes('year') ? saved : ''; // no period saved: taken as a year's
  }
  // "City and state": all of what the box asks for. A whole address in one box is left to you.
  function placeFor(s, f) {
    const l = norm(f.raw || f.label);
    if (/\b(street|zip|postal|postcode)\b/.test(l)) return '';
    if (f.type === 'select' || f.type === 'combo') return s('city');
    return [s('city'), /\b(state|province)\b/.test(l) && s('state'), /\bcountry\b/.test(l) && s('country')].filter(Boolean).join(', ');
  }

  // ------------------------------------------------------------------ work permission, for the country a question asks about
  // My details holds two lists: the countries you may work in, and those where you need sponsorship. A question is
  // answered for the country it names, for the one you live in when it asks about that, and otherwise for the job's own.
  // A country on neither list, several that differ, or a place Lookout cannot tell is left to you, with the reason (f.say).
  let here = null; // the question being answered: may you work there, do you need a sponsor there
  // "Georgia" is a country and a state, "New England" is not England: these name nothing for certain
  const NAMED = [...(V.countries || []).flatMap(([c, alts]) => [c, ...alts].map(w => [norm(w), c === 'Georgia' ? null : [c]])).filter(([w]) => w.length > 2),
    ...Object.entries(V.regions || {}).map(([r, list]) => [norm(r), list]), ...['European Union', 'European Economic Area'].map(r => [norm(r), V.regions?.EU || null]), ['latin america', V.regions?.LATAM || null],
    ...['south america', 'central america', 'new south wales', 'new england', 'new mexico', 'north korea'].map(w => [w, null])].filter(([w]) => w.length > 2).sort((a, b) => b[0].length - a[0].length);
  const COUNTRY = new Map((V.countries || []).flatMap(([c, alts]) => [c, ...alts].map(w => [norm(w), c])));
  const countryList = text => [...new Set(String(text ?? '').split(/[,;\n]/).map(x => COUNTRY.get(norm(x))).filter(Boolean))];
  /** The countries named in a text: { list, unsure } (unsure: it names a place that could be more than one thing). */
  function named(text) {
    let t = ` ${norm(text)} `; const list = new Set(); let unsure = false;
    for (const [w, cs] of NAMED) { if (!t.includes(` ${w} `)) continue; t = t.split(` ${w} `).join(' | '); if (cs) cs.forEach(c => list.add(c)); else unsure = true; }
    return { list: [...list], unsure };
  }
  const PLACE = /\b(country|countries|location|region|state|province|city|place|territory|jurisdiction|here)\b/;
  const LIVE = /\b(country|location|place|region)( \w+){0,3} you (\w+ )?(reside|live|are (\w+ )?(living|located|based|residing))\b|\bcountry of (your )?residence\b|\bwhere you (\w+ )?(reside|live|are (\w+ )?(living|located|based))\b|\byour (own |current |home )*(country|location)\b/;
  // "US", "U.S." and "UK" only as written so: "tell us" names no country
  const spelt = t => String(t ?? '').replace(/\bU\.\s?S\.?(\s?A\b\.?)?(?![A-Za-z])|\bUSA?\b/g, ' United States ').replace(/\bU\.\s?K\.?(?![A-Za-z])|\bUK\b/g, ' United Kingdom ').replace(/\b(EU|EEA)\b/g, ' European Union ');
  /** Where a question about work permission is about: a list of countries, or null when it cannot be told. */
  function askedWhere(f) {
    const full = spelt(f.raw || f.label);
    if (/\b(skip|except|excluding|outside|other than|unless)\b/i.test(full)) return null; // the country it names is the one it is not about
    if (/\byou( have| ve)? (selected|select|chose|chosen|choose|indicated|listed|entered|mentioned)\b|\b(selected|chosen) (country|location)\b|\babove\b/.test(norm(full))) return null; // it hangs on another answer
    // examples ("e.g. an H-1B visa", "for example, in the U.S. on an F-1") do not say where the job is
    const cut = []; const drop = m => { cut.push(m); return ' '; };
    const text = full.replace(/\([^()]*\b(?:for example|for instance|e\.?\s?g\b|i\.?\s?e\b|such as|ex:|incl)[^()]*\)/gi, drop).replace(/\b(?:for example|for instance|e\.\s?g\b|i\.\s?e\b|such as)[^?]*/gi, drop);
    const role = countryList((arg.role?.countries || []).join(',')); const same = l => l.length === role.length && l.every(c => role.includes(c));
    // the question itself first; what stands before or after it only when the question names no place of its own
    const ask = text.split(/(?<=[.!?:])\s+/).filter(x => /\?\s*$/.test(x)).pop() || text; const n = norm(ask);
    const q = named(ask); if (q.unsure) return null; if (q.list.length) return q.list;
    if (LIVE.test(n)) { const c = countryList(arg.values?.country); return c.length ? c : null; }
    // a place Lookout does not know ("in Texas", "in Dubai")
    const odd = ask.match(/\b(?:in|within|inside|working from|work from|en|au|aux|im|em)\s+(?:the\s+|an?\s+|la\s+|l['’])?(\p{Lu}[\p{L}.-]*)/u);
    if (odd && !/^(country|countries|job|location|region|role|position|posting|place|state|province|city|territory|company|area|future|order)/i.test(odd[1])) return null;
    if (!PLACE.test(n)) {
      const rest = named(text); if (rest.unsure) return null; if (rest.list.length) return !role.length || same(rest.list) ? rest.list : null;
      if (cut.some(x => named(x).list.length)) return role.length && same(named(cut.join(' ')).list) ? role : null;
    }
    return role.length ? role : null;
  }
  function workFor(kind, f) {
    const d = arg.values || {}; const may = countryList(d.workCountries), need = countryList(d.sponsorCountries), rest = /\b(every|all|any) other\b/i.test(d.sponsorCountries || '');
    if (!may.length && !need.length && !rest) return ''; // nothing saved: "not in My details yet"
    const where = askedWhere(f); if (!where) { f.say = 'answer this yourself: Lookout cannot tell which country it asks about'; return ''; }
    const at = where.map(c => ({ c, may: may.includes(c), needs: need.includes(c) || (rest && !may.includes(c)) }));
    const open = at.filter(x => !x.may && !x.needs); if (open.length) { f.say = `answer this yourself: ${open.length === 1 ? `${open[0].c} is` : 'one of its countries is'} on neither of your country lists`; return ''; }
    const said = [...new Set(at.map(x => (kind === 'workAuth' ? x.may : kind === 'sponsorship' ? x.needs : x.may && !x.needs)))];
    // "Do you require a visa?" is not about a sponsor: a permit you hold already is one too
    const visa = kind === 'sponsorship' && !said[0] && !/spons|support|assist|parrain|patrocin/.test(norm(f.raw || f.label));
    if (said.length > 1 || visa) { f.say = visa ? 'answer this yourself: it asks about a visa, not about sponsorship' : 'answer this yourself: it names countries with different answers'; return ''; }
    here = { where, may: at.every(x => x.may), needs: at.some(x => x.needs) };
    return said[0] ? 'Yes' : 'No';
  }

  function valueFor(kind, f, fields) {
    const d = arg.values || {}; const s = k => String(d[k] ?? '').trim();
    switch (kind) {
      case 'workAuth': case 'sponsorship': case 'workFree': return workFor(kind, f);
      case 'city': return placeFor(s, f);
      case 'state': return !/^(select|combo)$/.test(f.type) && s('state') && /\bcountry\b/.test(norm(f.raw || f.label)) ? [s('state'), s('country')].filter(Boolean).join(', ') : s('state');
      case 'expectedSalary': case 'currentSalary': return payFor(s(kind), `${f.raw || ''} ${f.label}`);
      // a grade out of 10 is not one "on a 4.0 scale"
      case 'grade': { const m = String(f.raw || f.label).match(/(?:out of|scale of|\/)\s*(\d+)|\b(\d+)(?:\.0+)?[\s-]*(?:point )?scale/i); const top = m && (m[1] || m[2]); return top && !new RegExp(`(/|out of)\\s*${top}\\b`, 'i').test(s('grade')) ? '' : s('grade'); }
      case 'fullName': return s('fullName') || [s('firstName'), s('lastName')].filter(Boolean).join(' ');
      case 'location': return s('location') || [s('city'), s('country')].filter(Boolean).join(', ');
      case 'phone': { const cc = s('phoneCountryCode'); const n = s('phone'); if (!n) return ''; const split = fields.some(x => x.kind === 'phoneCountryCode'); if (split && cc && n.startsWith('+')) return n.replace(new RegExp(`^\\+${cc.replace(/\D/g, '')}[\\s-]*`), ''); /* the code has its own box here */ return split || !cc || n.startsWith('+') ? n : `${cc.startsWith('+') ? cc : '+' + cc} ${n}`; }
      case 'phoneCountryCode': { const cc = s('phoneCountryCode'); return f.type === 'select' || f.type === 'combo' ? (cc || s('country')) : cc; }
      case 'otherLink': return s('otherLink').split(/\n/)[0].trim();
      case 'gradYear': return asDate(s('gradYear'), f);
      case 'preferredName': return s('preferredName');
      case 'portfolio': return s('portfolio') || s('github'); // no site of their own: their GitHub is their website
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
    here = null;
    const value = assigned !== null ? assigned : f.cls === 'fill' ? valueFor(f.kind, f, fields) : '';
    if (!value) return f.cls !== 'fill' ? 'unknown' : f.say || (!KIND[f.kind]?.by && String(arg.values?.[f.kind] ?? '').trim()) ? 'needs' : 'missing'; // saved, but not in a form this control takes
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
    return { key: f.key, sig: sig(f), label: f.label, kind: f.kind, cls: f.cls, how: f.how, score: f.score, type: f.type, required: !!f.required, status: status || '', empty, ...(f.say ? { say: f.say } : {}),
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

  // ------------------------------------------------------------------ the person's agent: read the form and set answers by id
  // (extension/autoapply.js relays these for src/formhands.mjs). Each control and button gets an id that stays the same
  // for this page's life, so the agent can read, answer and read again. The same hard limits as filling: never a
  // password, code, card, bank or ID box, never an agreement, never anything while a sign-in, code or check is up, never
  // inside a bot check or cookie box (offLimits: those controls are not even listed).
  S.idOf ||= new WeakMap(); S.idEl ||= new Map(); S.nextId ||= 1;
  const idFor = (el, p) => { let id = S.idOf.get(el); if (!id) { id = `${p}${S.nextId++}`; S.idOf.set(el, id); } S.idEl.set(id, el); return id; };
  const CONTROL = f => f.type === 'select' ? 'select' : f.type === 'radio' ? 'radio' : f.type === 'buttons' ? 'yesno' : f.type === 'checkbox' ? (f.els.length > 1 ? 'checkboxes' : 'checkbox')
    : f.type === 'combo' ? 'combobox' : f.type === 'search' ? 'search' : f.type === 'file' ? 'file' : f.type === 'textarea' || f.type === 'editable' ? 'textarea'
    : /^(date|month|week|time|datetime-local)$/.test(f.type) ? 'date' : f.type === 'password' ? 'password' : /^(email|tel|number|url)$/.test(f.type) ? f.type : 'text';
  const lockOf = f => f.type === 'password' || f.kind === 'password' ? 'password' : f.kind === 'otp' ? 'code' : f.cls === 'never' ? 'sensitive' : f.cls === 'agreement' ? 'agreement' : '';
  const LOCK_SAY = {
    password: 'This is a password box. Lookout never types a password: the person does this part.',
    code: 'This is a one-time code box. Lookout never types a code: the person does this part.',
    sensitive: 'This box asks for a card, bank or government ID number or a security answer. Lookout never fills it: the person does this part.',
    agreement: 'This is an agreement or consent. Only the person can accept it: leave it for them.',
  };
  const BTN = {
    submit: /^(submit|submit (my |your |the )?application|send( my| the)? application|apply|apply now|apply for (this|the) (job|position|role)|send|complete( my)? application|finish|finish and submit|review and submit|submit and finish|confirm and submit|submit now)$/,
    next: /^(next|continue|save and continue|save continue|next step|continue to next step|proceed|review|review application|save and next|next page|continue to review)$/,
    add: /^(\+ ?)?add( another| more| an? \w+| another \w+)?( \w+)?$/,
    back: /^(back|previous|go back|prev|previous step)$/,
    // never pressed by the agent: signing in or up, agreeing, cookies, leaving with another site's account, deleting
    blocked: /sign ?in|log ?in|sign ?up|register|create (an )?account|forgot|password|agree|accept|consent|cookie|delete|withdraw|remove|linkedin|indeed|google|facebook|apple|github|pay\b|purchase|buy|subscribe|log ?out|sign ?out|verify|captcha|human/,
  };
  const btnText = el => clean(el.tagName === 'INPUT' ? el.value || el.getAttribute('aria-label') : (el.innerText || el.textContent || el.getAttribute('aria-label') || el.value || '')).slice(0, 80);
  const btnKind = el => { const t = norm(btnText(el)); if (BTN.blocked.test(t)) return 'blocked'; for (const k of ['submit', 'next', 'add', 'back']) if (BTN[k].test(t)) return k; return el.closest('form') && (el.type === 'submit' || el.getAttribute('type') === 'submit') ? 'submit' : 'other'; };
  const MOVE = /\b(next|continue|submit|apply|send|review|finish|proceed|add|back|previous|save)\b/;
  function buttons(fields) {
    const inFields = new Set(fields.flatMap(f => f.els));
    const all = qa('button, input[type=submit], input[type=button], [role="button"], a[role="button"]').filter(b => shown(b) && !offLimits(b) && !inFields.has(b) && !b.closest('#lookout-banner') && b.getAttribute('aria-hidden') !== 'true' && !b.matches('button[aria-haspopup="listbox"], [role="combobox"]'));
    const keep = all.filter(b => b.closest('form') || MOVE.test(norm(btnText(b))) || b.type === 'submit');
    return keep.map(b => ({ id: idFor(b, 'b'), text: btnText(b), kind: btnKind(b), disabled: !!b.disabled || b.getAttribute('aria-disabled') === 'true' })).filter(b => b.text);
  }
  const errorNear = f => {
    const el = f.el; const said = new Set();
    const ids = [el.getAttribute('aria-errormessage'), el.getAttribute('aria-invalid') === 'true' ? el.getAttribute('aria-describedby') : ''].filter(Boolean).join(' ').split(/\s+/).filter(Boolean);
    for (const id of ids) { const n = byId(el, id); if (n && shown(n)) { const t = textOf(n); if (t && t.length <= 200) said.add(t); } }
    const box = (system ? el.closest(system.container) : null) || el.closest('.field-wrapper, .form-group, .field, fieldset, [class*="question" i], [class*="field" i]') || (f.els.length > 1 ? commonParent(f.els) : el.parentElement);
    if (box && !/^(FORM|BODY)$/.test(box.tagName)) for (const n of box.querySelectorAll('[role="alert"], [class*="error" i], [class*="invalid" i], [id*="error" i]')) {
      if (n.matches('input, select, textarea') || n.querySelector('input, select, textarea') || !shown(n)) continue; const t = textOf(n); if (t && t.length >= 3 && t.length <= 200) said.add(t);
    }
    return [...said].slice(0, 2).join(' ');
  };
  const listOptions = f => {
    if (f.type === 'select' || f.type === 'radio' || f.type === 'buttons' || (f.type === 'checkbox' && f.els.length > 1)) return f.options.filter(o => !o.ph && !isPlaceholder(o.text)).map(o => o.text);
    if (f.el.tagName === 'INPUT' && f.el.list) return [...f.el.list.options].map(o => clean(o.value || o.textContent)).filter(Boolean);
    if (f.type === 'combo') { const ids = [f.el.getAttribute('aria-controls'), f.el.getAttribute('aria-owns')].filter(Boolean).flatMap(s => s.split(/\s+/)); const l = ids.map(id => byId(f.el, id)).find(Boolean); const o = l ? [...l.querySelectorAll('[role="option"]')].map(textOf).filter(Boolean) : []; return o.length ? o : null; }
    return null;
  };
  const captchaDone = () => { const t = qa('[name="g-recaptcha-response"], [name="h-captcha-response"], [name="cf-turnstile-response"]'); return t.length > 0 && t.some(x => String(x.value || '').length > 20); };
  // Files the page has already taken: some systems (Greenhouse) remove the file box once a file is in and show its name
  // instead, so the box is no longer among the fields. { box: 'Resume/CV', file: 'Sam-Example-CV.pdf' }
  const FILE_NAME = /^[^\\/:*?"<>|\n]{1,120}\.(pdf|docx?|rtf|txt|odt|pages)$/i;
  function attachedFiles() {
    const out = []; const seen = new Set();
    for (const g of qa('[role="group"], fieldset, [class*="file-upload" i], [class*="fileupload" i], [class*="attachment" i]')) {
      if (!shown(g) || offLimits(g) || g.querySelector('input[type="file"]')) continue;
      const leaf = [...g.querySelectorAll('p, span, a, div, li, strong')].find(x => !x.childElementCount && shown(x) && FILE_NAME.test(textOf(x))); if (!leaf || seen.has(leaf)) continue;
      seen.add(leaf); const file = textOf(leaf); const by = (g.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map(id => textOf(byId(g, id))).filter(Boolean).join(' ');
      const box = clean(by || g.getAttribute('aria-label') || textOf(g.querySelector('legend, label, [class*="label" i]')) || textOf(g).split(file)[0]).slice(0, 120);
      out.push({ box, file });
    }
    return out.slice(0, 10);
  }
  function agentRead(fields) {
    const g = gates(fields); const MAXF = 150, MAXO = 40;
    const list = fields.slice(0, MAXF).map(f => {
      const lock = lockOf(f); const opts = listOptions(f); const personal = f.cls === 'left';
      let now = ''; try { now = current(f); } catch { }
      const o = { id: idFor(f.el, 'f'), label: f.label || '', control: CONTROL(f), required: !!f.required };
      if (f.kind && f.kind !== 'other' && f.kind !== 'file') o.looksLike = f.kind;
      // what is in it now: never the value of a locked box, and for a personal question only whether it is answered
      if (lock) { o.locked = lock; o.answered = !!String(now || '').trim(); } else if (personal) o.answered = !!String(now || '').trim(); else o.value = String(now ?? '').slice(0, 600);
      if (personal && !lock) o.personal = true;
      if (opts) { o.options = opts.slice(0, MAXO).map(t => t.slice(0, 120)); if (opts.length > MAXO) o.optionsCapped = `${opts.length} options, the first ${MAXO} shown: give the answer as text and Lookout picks the matching option`; }
      else if (f.type === 'combo' || f.type === 'search') o.options = 'opens a list when used: give the answer as text and Lookout picks the matching option';
      if (f.el.maxLength > 0 && (f.type === 'text' || f.type === 'textarea')) o.maxLength = f.el.maxLength;
      if (f.type === 'date' || f.type === 'month') o.format = f.type === 'date' ? 'YYYY-MM-DD' : 'YYYY-MM';
      else if (f.el.getAttribute('placeholder') && o.control !== 'select') o.placeholder = clean(f.el.getAttribute('placeholder')).slice(0, 80);
      if (S.yours?.has(f.el) && String(now || '').trim()) o.typedByPerson = true;
      const err = errorNear(f); if (err) o.error = err;
      return o;
    });
    const bs = buttons(fields);
    return { url: location.href, title: document.title.slice(0, 200), heading: clean(document.querySelector('h1, h2')?.textContent).slice(0, 200), top: window === window.top, system: system ? system.name : '',
      gates: g.gates, inFormCheck: g.inFormCheck, checkDone: g.inFormCheck ? captchaDone() : undefined, frames: otherFrames(),
      attached: attachedFiles(), fields: list, buttons: bs.slice(0, 30), capped: fields.length > MAXF || bs.length > 30 ? `${fields.length} fields and ${bs.length} buttons on this part of the page; the first ${Math.min(MAXF, fields.length)} and ${Math.min(30, bs.length)} are listed` : undefined };
  }
  /** The option an agent's answer names: the same text or value, else the rules' match, else the one option holding it. */
  function agentOption(opts, value, kind) {
    const real = opts.filter(o => !o.ph && !isPlaceholder(o.text)); const v = norm(value); if (!v) return -1;
    const same = real.filter(o => norm(o.text) === v || (o.value && norm(o.value) === v)); if (same.length === 1) return same[0].i;
    const i = pickOption(opts, value, kind || 'other'); if (i >= 0) return i;
    const part = real.filter(o => { const t = norm(o.text); return v.length >= 3 && t.length >= 2 && (t.includes(v) || v.includes(t)); }); return part.length === 1 ? part[0].i : -1;
  }
  const optList = f => f.options.filter(o => !o.ph && !isPlaceholder(o.text)).slice(0, 25).map(o => `"${o.text.slice(0, 60)}"`).join(', ');
  async function agentSet(f, value) {
    const id = S.idOf.get(f.el); const no = why => ({ id, ok: false, why });
    const lock = lockOf(f); if (lock) return no(LOCK_SAY[lock]);
    if (f.type === 'file') return no('This is a file box: use form_attach_cv for the CV.');
    const now0 = current(f);
    if (S.yours?.has(f.el) && String(now0 || '').trim()) return no('The person typed this answer themselves: Lookout leaves it as it is.');
    const el = f.el; const yes = /^(yes|y|true|on|checked|tick|ticked|1|i do|i am)$/i; const nay = /^(no|n|false|off|unchecked|untick|unticked|0|)$/i;
    const v = Array.isArray(value) ? value.map(x => String(x)) : String(value ?? '');
    let done = false;
    if (f.type === 'select') {
      const i = agentOption(f.options, String(v), f.kind); if (i < 0) return no(`None of its options matches "${String(v).slice(0, 80)}". Its options: ${optList(f)}.`);
      try { el.focus({ preventScroll: true }); } catch { } setNative(el, 'selectedIndex', i); fire(el, 'input'); fire(el, 'change'); try { el.blur(); } catch { } done = el.selectedIndex === i;
    } else if (f.type === 'radio' || f.type === 'buttons' || (f.type === 'checkbox' && f.els.length > 1)) {
      const wanted = Array.isArray(v) ? v : f.type === 'checkbox' ? String(v).split(/\s*[,;]\s*/).filter(Boolean) : [String(v)];
      const picks = wanted.map(w => agentOption(f.options, w, f.kind)); const bad = wanted.filter((w, k) => picks[k] < 0);
      if (bad.length) return no(`None of its options matches ${bad.map(b => `"${b.slice(0, 60)}"`).join(', ')}. Its options: ${optList(f)}.`);
      if (f.type === 'checkbox') for (const o of f.options) { const want = picks.includes(o.i); if (o.el.checked !== want && mayClick(o.el, 'checkbox')) { o.el.click(); if (o.el.checked !== want) { setNative(o.el, 'checked', want); fire(o.el, 'input'); fire(o.el, 'change'); } } }
      else { const o = f.options[picks[0]].el; if (f.type === 'buttons') press(o, 'yesno'); else if (!o.checked && mayClick(o, 'radio')) { o.click(); if (!o.checked) { setNative(o, 'checked', true); fire(o, 'input'); fire(o, 'change'); } } }
      done = f.type === 'buttons' ? true : f.type === 'checkbox' ? f.options.every(o => o.el.checked === picks.includes(o.i)) : f.options[picks[0]].el.checked;
    } else if (f.type === 'checkbox') {
      const s = String(v).trim(); const want = yes.test(s) ? true : nay.test(s) ? false : null; if (want === null) return no('A single tick box takes "yes" (ticked) or "no" (not ticked).');
      if (el.checked !== want && mayClick(el, 'checkbox')) el.click(); done = el.checked === want;
    } else if (f.type === 'combo' || f.type === 'search') {
      if (!String(v).trim()) return no('Give the answer as text; Lookout opens the list and picks the matching option.');
      const seen = []; const r = await fillCombo(f, String(v), f.kind || 'other', seen); done = !!r;
      if (!done) return no(seen.length ? `None of the options it offered matches "${String(v).slice(0, 80)}". It offered: ${[...new Set(seen)].slice(0, 25).map(t => `"${t.slice(0, 60)}"`).join(', ')}.` : `It offered no option for "${String(v).slice(0, 80)}" (some lists only search after Enter, which Lookout never presses). Try a shorter answer, or leave it for the person.`);
    } else {
      const s = String(v);
      if (el.readOnly) return no('This box is read-only on the page.');
      if (el.maxLength > 0 && s.length > el.maxLength) return no(`The answer is ${s.length} characters and this box takes at most ${el.maxLength}. Shorten it.`);
      typeInto(el, s); done = f.type === 'editable' ? clean(el.innerText) === clean(s) : el.value === s;
      // a page may format what was typed (a phone number gets spaces, a country code in front): the same letters and digits count as taken
      if (!done && f.type !== 'editable') { const bare = x => String(x ?? '').replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase(); done = !!bare(s) && bare(el.value).endsWith(bare(s)); }
      if (!done && (f.type === 'date' || f.type === 'month')) return no(`The box did not take "${s}". It takes ${f.type === 'date' ? 'YYYY-MM-DD' : 'YYYY-MM'}.`);
    }
    if (!done) return no('The page did not take the answer. Read the form again to see what it holds.');
    S.filled.set(f.el, current(f)); S.ever.add(f.el); mark(f);
    const now = current(f);
    return { id, ok: true, now: f.cls === 'left' ? undefined : String(now ?? '').slice(0, 300) };
  }

  const fields = collect();
  fields.forEach((f, i) => { f.key = String(i); });
  S.fields = fields;
  if (cmd === 'read') return agentRead(fields);
  if (cmd === 'set') {
    fields.forEach(f => idFor(f.el, 'f'));
    const g = gates(fields);
    if (g.gates.length) return { refused: g.gates[0].kind, results: [] }; // a sign-in, code or check is up: nothing is touched
    const results = [];
    for (const it of (Array.isArray(arg.items) ? arg.items : []).slice(0, 80)) {
      const f = fields.find(x => S.idOf.get(x.el) === String(it?.id));
      if (!f) { results.push({ id: String(it?.id), ok: false, why: 'No such field on this page now. Read the form again: it may have changed.' }); continue; }
      try { results.push(await agentSet(f, it.value)); } catch (e) { results.push({ id: String(it.id), ok: false, why: `It could not be filled (${String(e?.message || e).slice(0, 120)}).` }); }
    }
    return { results };
  }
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
